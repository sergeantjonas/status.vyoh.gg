#!/usr/bin/env python3
"""Probe each target in targets.toml, write status.json, and POST state
transitions to notify.vyoh.gg. Runs inside .github/workflows/probe.yml.

Previous status comes from the live site (fetched by the workflow before this
script runs), so state transitions survive across runs without the workflow
having to commit anything back to the repo.

A host counts as down for a cycle only if every in-run attempt fails, and a
down alert fires only after CONFIRM_CYCLES such cycles in a row. Runner network
blips and momentary proxy 502s usually clear before the next run and don't page.
A recovery alert fires only for a host whose down alert fired.

Each run also reads the certificate every host serves, and alerts once when one
should have been renewed by now. That is separate from up and down: the site
still works.

If any alert fails to deliver to notify-hub, the script exits non-zero.
GitHub Actions then emails the workflow-failure notification, which doubles as
the box-is-down alert (the hub lives on the same box the prober watches).

Hub contract — POST {NOTIFY_HUB_URL} with Authorization: Bearer <secret>:
	{ "key": "...", "title": "...", "body": "...", "url": "..." }
No `source` field; the hub infers it from the secret. Response is 202 with
{ "duplicate": true/false } on success. See commonplace's notify-hub.md.
"""

from __future__ import annotations

import http.client
import json
import os
import socket
import ssl
import sys
import time
import tomllib
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

# One entry per probe cycle, kept for the page's 24h strip. Pruned by age
# rather than count because the cadence depends on which trigger fires.
# A single bad probe shows as one red tick, not a whole day going red.
HISTORY_WINDOW = 24 * 3600

REPO = Path(__file__).resolve().parent
TARGETS = REPO / "targets.toml"
STATUS = REPO / "status.json"
NOTIFY_HUB_URL = os.environ.get("NOTIFY_HUB_URL", "").rstrip("/")
NOTIFY_HUB_SECRET = os.environ.get("NOTIFY_HUB_SECRET", "")

TIMEOUT = 15
RETRIES = 2
RETRY_DELAY = 5
# At the 15-min Worker cadence, a real outage alerts 15–30 min after it starts.
CONFIRM_CYCLES = 2
# Certbot renews with a third of the lifetime left. A share and not a number of
# days, because Let's Encrypt is shortening its certificates. With 90 days this
# warns at 22, a week after the first attempt to renew.
CERT_WARN_SHARE = 1 / 4
UA = "status.vyoh.gg prober (+https://github.com/sergeantjonas/status.vyoh.gg)"


def describe(code: int, err: str | None) -> str:
	return f"HTTP {code}" if code else (err or "no response")


def probe_once(host: str, path: str, expected: list[int]) -> tuple[bool, int, str | None]:
	url = f"https://{host}{path}"
	req = urllib.request.Request(url, method="GET", headers={"User-Agent": UA})
	try:
		with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
			code = resp.status
	except urllib.error.HTTPError as e:
		code = e.code
	except (urllib.error.URLError, socket.timeout, TimeoutError, ssl.SSLError, ConnectionError) as e:
		return False, 0, str(e)
	except http.client.HTTPException as e:
		# A malformed response (BadStatusLine, LineTooLong) escapes urllib
		# unwrapped and would crash the run before status.json is written.
		# repr, not str: str() is the raw status line, CRLF included. Capped
		# because that line can run to 64 KiB and the hub 400s a body over
		# 2000 chars, which would fail the run as a false box-down.
		return False, 0, repr(e)[:200]
	return (code in expected), code, None


def probe(host: str, path: str, expected: list[int]) -> tuple[bool, int, str | None, list[str]]:
	"""Probe with up to RETRIES retries. Also returns each failed attempt's
	outcome, so the Actions log shows what a retry absorbed."""
	failures: list[str] = []
	for attempt in range(1 + RETRIES):
		if attempt:
			time.sleep(RETRY_DELAY)
		ok, code, err = probe_once(host, path, expected)
		if ok:
			break
		failures.append(describe(code, err))
	return ok, code, err, failures


def read_certificate(host: str) -> dict | None:
	"""The certificate the host serves, or None when it cannot be read. An
	expired one cannot: the handshake refuses it, and the probe reports down."""
	try:
		with socket.create_connection((host, 443), timeout=TIMEOUT) as sock:
			with ssl.create_default_context().wrap_socket(sock, server_hostname=host) as tls:
				cert = tls.getpeercert()
		return {
			"serial": cert["serialNumber"],
			"issued": ssl.cert_time_to_seconds(cert["notBefore"]),
			"expires": ssl.cert_time_to_seconds(cert["notAfter"]),
		}
	except (OSError, KeyError, ValueError) as e:
		print(f"could not read the certificate of {host}: {e}", file=sys.stderr)
		return None


def renewal_overdue(cert: dict, now: int) -> bool:
	return cert["expires"] - now < (cert["expires"] - cert["issued"]) * CERT_WARN_SHARE


def certificate_envelopes(changes: list[tuple[str, dict, bool]], now: int) -> list[dict]:
	"""One message per certificate, because several hosts can share one. The key
	holds the serial, so the hub drops a repeat after a lost status.json. It also
	drops the message for a host that gets the renewed certificate a run later."""
	hosts: dict[tuple[str, bool], list[str]] = {}
	certs: dict[str, dict] = {}
	for host, cert, overdue in changes:
		hosts.setdefault((cert["serial"], overdue), []).append(host)
		certs[cert["serial"]] = cert
	envelopes = []
	for (serial, overdue), names in hosts.items():
		days = (certs[serial]["expires"] - now) // 86400
		more = f" and {len(names) - 1} more" if len(names) > 1 else ""
		envelopes.append({
			"key": f"cert:{serial}:{'expiring' if overdue else 'renewed'}",
			"title": f"Certificate of {names[0]}{more} {'was not renewed' if overdue else 'is renewed'}",
			"body": f"{days} days left. Used by: {', '.join(names)}"[:1000],
			"url": "https://status.vyoh.gg/",
		})
	return envelopes


def notify(host: str, state: str, code: int, err: str | None, checked_at: int) -> bool:
	"""Tell notify-hub that a host went down or recovered. True on 2xx."""
	if state == "down":
		envelope = {
			"key": f"{host}:down:{checked_at}",
			"title": f"{host} is down",
			"body": describe(code, err),
			"url": "https://status.vyoh.gg/",
		}
	else:
		envelope = {
			"key": f"{host}:up:{checked_at}",
			"title": f"{host} recovered",
			"body": f"HTTP {code}",
			"url": "https://status.vyoh.gg/",
		}
	return post(envelope, f"{host} {state}")


def post(envelope: dict, label: str) -> bool:
	"""POST an envelope to notify-hub. Return True on 2xx.
	The envelope matches the hub's /messages contract: no `source` field
	(the Bearer secret identifies the source), key has no whitespace."""
	if not NOTIFY_HUB_URL or not NOTIFY_HUB_SECRET:
		print(f"notify-hub not configured; could not deliver {label}", file=sys.stderr)
		return False

	req = urllib.request.Request(
		NOTIFY_HUB_URL,
		data=json.dumps(envelope).encode(),
		method="POST",
		headers={
			"Content-Type": "application/json",
			"Authorization": f"Bearer {NOTIFY_HUB_SECRET}",
		},
	)
	# The key is fixed across attempts, so the hub dedupes a retry whose
	# predecessor landed but lost its response.
	for attempt in range(1 + RETRIES):
		if attempt:
			time.sleep(RETRY_DELAY)
		try:
			with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
				if 200 <= resp.status < 300:
					return True
				print(f"notify-hub returned {resp.status} for {label}", file=sys.stderr)
				return False
		except urllib.error.HTTPError as e:
			# 5xx is hub trouble and worth another attempt. 4xx (bad envelope,
			# bad secret) repeats identically. Either way a False fails the
			# workflow so the owner sees it in the failure email.
			print(f"notify-hub returned HTTP {e.code} for {label}", file=sys.stderr)
			if e.code < 500:
				return False
		except Exception as e:
			print(f"notify-hub POST failed for {label}: {e}", file=sys.stderr)
	return False


def load_previous() -> dict[str, dict]:
	if not STATUS.exists():
		return {}
	try:
		data = json.loads(STATUS.read_text())
	except Exception:
		return {}
	return {t["host"]: t for t in data.get("targets", [])}


def update_history(prev_history: list, ts: int, state: str) -> list:
	"""Append this probe's result to the per-probe history, drop entries
	older than HISTORY_WINDOW, chronologically ordered oldest-first."""
	# Normalise defensively — a prior malformed status.json shouldn't crash.
	history = []
	for entry in prev_history or []:
		if isinstance(entry, list) and len(entry) == 2 and isinstance(entry[0], int):
			history.append([entry[0], entry[1]])

	history.append([ts, state])
	cutoff = ts - HISTORY_WINDOW
	return [entry for entry in history if entry[0] > cutoff]


def main() -> None:
	config = tomllib.loads(TARGETS.read_text())
	previous = load_previous()
	now = int(time.time())
	results: list[dict] = []
	transitions: list[tuple[str, str, int, str | None]] = []
	cert_changes: list[tuple[str, dict, bool]] = []

	targets = [
		(t["host"], t.get("path", "/"), t.get("expected", [200, 301, 302]), t.get("group", "other"))
		for t in config.get("target", [])
	]
	# Concurrent so retries against a dead box cost one host's worth of
	# timeouts rather than one per host.
	with ThreadPoolExecutor(max_workers=len(targets) or 1) as pool:
		outcomes = list(pool.map(lambda t: probe(*t[:3]), targets))
		certs = list(pool.map(lambda t: read_certificate(t[0]), targets))

	for (host, path, expected, group), (ok, code, err, failures), cert in zip(targets, outcomes, certs):
		state = "up" if ok else "down"
		prev = previous.get(host, {})
		history = update_history(prev.get("history", []), now, state)

		# Missing gate fields: treat a stored down as already alerted, so its
		# recovery still notifies and the outage isn't alerted twice.
		was_down = prev.get("state") == "down"
		fail_streak = 0 if ok else prev.get("fail_streak", int(was_down)) + 1
		# Set on attempt, not delivery: an undelivered alert fails the
		# workflow, and the failure email stands in for it.
		alerted = prev.get("alerted", was_down)
		if not ok and not alerted and fail_streak >= CONFIRM_CYCLES:
			transitions.append((host, "down", code, err))
			alerted = True
		elif ok and alerted:
			transitions.append((host, "up", code, err))
			alerted = False

		cert_alerted = prev.get("cert_alerted", False)
		# Only one that was read now: a stored one may have been renewed since.
		if cert and renewal_overdue(cert, now) != cert_alerted:
			cert_alerted = not cert_alerted
			cert_changes.append((host, cert, cert_alerted))
		cert = cert or prev.get("cert")

		line = f"{host:24} {state:4} {describe(code, err)}"
		if ok and failures:
			line += f"  after {len(failures)} failed: {'; '.join(failures)}"
		if not ok:
			line += f"  streak {fail_streak}/{CONFIRM_CYCLES}"
		if cert:
			line += f"  cert {(cert['expires'] - now) // 86400}d"
		# Flushed so it lands ahead of notify's stderr lines in the Actions log.
		print(line, flush=True)

		results.append({
			"host": host,
			"group": group,
			"path": path,
			"state": state,
			"code": code,
			"error": err,
			"checked_at": now,
			"last_ok": now if ok else prev.get("last_ok", 0),
			"last_fail": now if not ok else prev.get("last_fail", 0),
			"history": history,
			"fail_streak": fail_streak,
			"alerted": alerted,
			"cert": cert,
			"cert_alerted": cert_alerted,
		})

	def write_status() -> None:
		STATUS.write_text(json.dumps({
			"generated_at": now,
			"targets": results,
		}, indent=2) + "\n")

	write_status()

	all_delivered = True
	for host, state, code, err in transitions:
		# Once one delivery fails the rest almost certainly fail the same way
		# (hub down with the box, or a bad secret), and every further attempt
		# only delays the failure email.
		if not all_delivered:
			print(f"skipped notify-hub for {host} {state}", file=sys.stderr)
		elif not notify(host, state, code, err, now):
			all_delivered = False
	for envelope in certificate_envelopes(cert_changes, now):
		if not all_delivered:
			print(f"skipped notify-hub for {envelope['key']}", file=sys.stderr)
		elif not post(envelope, envelope["key"]):
			all_delivered = False

	if not all_delivered:
		# Unlike an outage, nothing else would name the certificate later, so the
		# next run tries again. The hub drops what did arrive after all.
		changed = {host for host, _, _ in cert_changes}
		for result in results:
			if result["host"] in changed:
				result["cert_alerted"] = not result["cert_alerted"]
		write_status()
		sys.exit(1)


if __name__ == "__main__":
	main()
