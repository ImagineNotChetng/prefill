#!/usr/bin/env python3
"""Ruy end-to-end smoke checks (M0 + M1).

Default (no real credentials, no cost):
  - CLI help / unknown option behavior
  - one-shot provider failures via a local HTTP stub (401, 429 + Retry-After,
    5xx, dropped connection, 403 entitlement) and an unreachable base URL
  - streaming replay of the sanitized recorded provider stream fixture
  - streamed tool-call assembly, truncated stream and idle timeout
  - settings.json + env precedence and AGENTS.md/CLAUDE.md context bounds
  - interactive JSONL sessions: multi-turn context, --continue, /new, 0600,
    id/parentId chain, truncated-tail and dangling-tool-call repair
  - Ctrl+C cancellation during a stalled/slow stream

Live, opt-in (RUY_SMOKE_LIVE=1 and OPENCODE_API_KEY set):
  - M0 read-only diagnosis task on capacity_batch (non-streaming one-shot)
  - M0 step-cap check (RUY_MAX_STEPS=1)
  - M1 live streaming REPL: multi-turn memory, streamed tool call on the
    fixture, session file, and --continue reload

Writes evals/smoke/result.json and exits 0 only if every executed check passed.
"""

from __future__ import annotations

import fcntl
import json
import os
import pty
import re
import select
import shutil
import signal
import stat
import struct
import subprocess
import tempfile
import termios
import threading
import time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def cargo_target_dir() -> Path:
    result = subprocess.run(
        ["cargo", "metadata", "--no-deps", "--format-version", "1"],
        cwd=str(ROOT),
        text=True,
        capture_output=True,
    )
    if result.returncode == 0:
        try:
            return Path(json.loads(result.stdout)["target_directory"])
        except (KeyError, ValueError):
            pass
    return ROOT / "target"


BIN = cargo_target_dir() / "debug" / "ruy"
FIXTURE = ROOT / "evals" / "fixtures" / "capacity_batch"
STREAM_FIXTURE = ROOT / "evals" / "smoke" / "fixtures" / "stream_text.sse"
RESULT_PATH = ROOT / "evals" / "smoke" / "result.json"

DIAGNOSIS_QUESTION = (
    "In this repository, which file and function decides whether a batch fits within the "
    "allowed capacity? State the allowed capacity, the exact comparison used, and cite the "
    "file and line. Do not modify files."
)
STEP_CAP_TASK = "Read src/lib.rs and explain what validate_batch does in one sentence."
REQUIRED_ANSWER_TOKENS = ["validate_batch", "src/lib.rs", "MAX_BATCH_ITEMS", ">=", "4"]

SUMMARY_RE = re.compile(
    r"^\[(?P<model>[^·\n]+?) · (?P<steps>\d+) step\(s\) · (?P<tool_calls>\d+) tool call\(s\)"
    r"(?: · (?P<prompt>\d+) prompt / (?P<completion>\d+) completion / (?P<total>\d+) total tokens"
    r"(?: · (?P<cached>\d+) cached)?(?: · \$(?P<cost>\d+\.\d+))?)?"
    r"(?: · ttft (?P<ttft_ms>\d+) ms)?"
    r" · (?P<elapsed>[\d.]+)s\]$",
    re.MULTILINE,
)

SAMPLE_USAGE = {
    "prompt_tokens": 10,
    "completion_tokens": 5,
    "total_tokens": 15,
}


def base_env() -> dict[str, str]:
    env = os.environ.copy()
    for name in (
        "OPENCODE_API_KEY",
        "RUY_MODEL",
        "RUY_BASE_URL",
        "RUY_MAX_STEPS",
        "RUY_HOME",
        "RUY_REASONING_EFFORT",
        "RUY_CONTEXT_WINDOW",
        "RUY_MAX_OUTPUT_TOKENS",
        "RUY_BUDGET_USD",
        "RUY_STREAM_IDLE_TIMEOUT_MS",
    ):
        env.pop(name, None)
    return env


def make_env(home: Path, base_url: str | None = None, api_key: str = "oc_sk_test_key", extra: dict | None = None) -> dict[str, str]:
    env = base_env()
    env["RUY_HOME"] = str(home)
    if base_url is not None:
        env["RUY_BASE_URL"] = base_url
    if api_key is not None:
        env["OPENCODE_API_KEY"] = api_key
    if extra:
        env.update(extra)
    return env


def run_process(args: list[str], cwd: Path, env: dict[str, str], input_text: str | None = None, timeout: int = 60):
    return subprocess.run(
        [str(BIN), *args],
        cwd=str(cwd),
        env=env,
        input=input_text,
        text=True,
        capture_output=True,
        timeout=timeout,
    )


def copy_fixture(tmp: Path) -> Path:
    workdir = tmp / "repo"
    shutil.copytree(FIXTURE, workdir)
    return workdir


def session_files(home: Path) -> list[Path]:
    root = home / "sessions"
    return sorted(root.glob("*/*.jsonl")) if root.exists() else []


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def file_mode(path: Path) -> int:
    return stat.S_IMODE(path.stat().st_mode)


# ---------------------------------------------------------------------------
# HTTP stub helpers
# ---------------------------------------------------------------------------


def send_json(handler: BaseHTTPRequestHandler, status: int, payload: dict, headers: dict | None = None) -> None:
    body = json.dumps(payload).encode()
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    if headers:
        for name, value in headers.items():
            handler.send_header(name, value)
    handler.end_headers()
    handler.wfile.write(body)
    handler.wfile.flush()


def sse_data(payload: dict) -> str:
    return f"data: {json.dumps(payload)}\n\n"


def sse_text_reply(text: str, usage: dict | None = SAMPLE_USAGE, finish: bool = True, done: bool = True) -> str:
    lines = [
        sse_data({"choices": [{"index": 0, "delta": {"role": "assistant", "content": text}, "finish_reason": None}]})
    ]
    final = {"choices": [{"index": 0, "delta": {}, "finish_reason": "stop" if finish else None}]}
    if usage is not None:
        final["usage"] = usage
    lines.append(sse_data(final))
    if done:
        lines.append("data: [DONE]\n\n")
    return "".join(lines)


def send_sse(handler: BaseHTTPRequestHandler, text: str) -> None:
    handler.send_response(200)
    handler.send_header("Content-Type", "text/event-stream")
    handler.send_header("Cache-Control", "no-cache")
    handler.end_headers()
    handler.wfile.write(text.encode())
    handler.wfile.flush()


def chat_completion(text: str, usage: dict | None = None) -> dict:
    return {
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": text},
                "finish_reason": "stop",
            }
        ],
        "usage": usage or SAMPLE_USAGE,
    }


def chat_tool_call(call_id: str = "call_cap_1", path: str = "src/lib.rs") -> dict:
    return chat_tool_calls([(call_id, "read_file", {"path": path})])


def chat_tool_calls(calls: list[tuple[str, str, dict]]) -> dict:
    return {
        "choices": [
            {
                "index": 0,
                "message": {
                    "role": "assistant",
                    "content": None,
                    "tool_calls": [
                        {
                            "id": call_id,
                            "type": "function",
                            "function": {"name": name, "arguments": json.dumps(arguments)},
                        }
                        for call_id, name, arguments in calls
                    ],
                },
                "finish_reason": "tool_calls",
            }
        ],
        "usage": SAMPLE_USAGE,
    }


def sse_tool_call_stream(call_id: str, name: str, arguments: dict) -> str:
    args = json.dumps(arguments)
    chunks = [
        {
            "choices": [
                {
                    "index": 0,
                    "delta": {
                        "role": "assistant",
                        "tool_calls": [
                            {
                                "index": 0,
                                "id": call_id,
                                "type": "function",
                                "function": {"name": name, "arguments": ""},
                            }
                        ],
                    },
                    "finish_reason": None,
                }
            ]
        },
        {
            "choices": [
                {
                    "index": 0,
                    "delta": {"tool_calls": [{"index": 0, "function": {"arguments": args}}]},
                    "finish_reason": "tool_calls",
                }
            ]
        },
        {"choices": [], "usage": SAMPLE_USAGE},
    ]
    return "".join(sse_data(chunk) for chunk in chunks) + "data: [DONE]\n\n"


def tool_call_partial_sse(complete: bool) -> str:
    chunks = [
        {
            "choices": [
                {
                    "index": 0,
                    "delta": {
                        "role": "assistant",
                        "tool_calls": [
                            {
                                "index": 0,
                                "id": "call_stub_1",
                                "type": "function",
                                "function": {"name": "read_file", "arguments": ""},
                            }
                        ],
                    },
                    "finish_reason": None,
                }
            ]
        },
        {
            "choices": [
                {
                    "index": 0,
                    "delta": {
                        "tool_calls": [{"index": 0, "function": {"arguments": '{"pa'}}]
                    },
                    "finish_reason": None,
                }
            ]
        },
    ]
    if complete:
        chunks.extend(
            [
                {
                    "choices": [
                        {
                            "index": 0,
                            "delta": {
                                "tool_calls": [{"index": 0, "function": {"arguments": 'th":"src/lib.rs"}'}}]
                            },
                            "finish_reason": "tool_calls",
                        }
                    ]
                },
                {"choices": [], "usage": SAMPLE_USAGE},
            ]
        )
    payload = "".join(sse_data(chunk) for chunk in chunks)
    if complete:
        payload += "data: [DONE]\n\n"
    return payload


class StubServer:
    def __init__(self, responder):
        self.responder = responder
        self.requests: list[dict] = []
        self.lock = threading.Lock()
        outer = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.0"

            def do_POST(self):
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length)
                try:
                    body = json.loads(raw.decode("utf-8"))
                except Exception:
                    body = None
                with outer.lock:
                    index = len(outer.requests)
                    outer.requests.append(
                        {
                            "path": self.path,
                            "authorization": self.headers.get("Authorization"),
                            "session_id": self.headers.get("x-opencode-session"),
                            "body": body,
                        }
                    )
                outer.responder(self, index, body)

            def log_message(self, format, *args):
                pass

        self.handler_cls = Handler
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), self.handler_cls)
        self.server.daemon_threads = True
        self.thread = None
        self.base_url = None

    def __enter__(self):
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        host, port = self.server.server_address
        self.base_url = f"http://{host}:{port}/v1"
        return self

    def __exit__(self, *args):
        self.server.shutdown()
        self.server.server_close()


# ---------------------------------------------------------------------------
# Summary parsing
# ---------------------------------------------------------------------------


def parse_summary(stderr: str) -> dict | None:
    matches = list(SUMMARY_RE.finditer(stderr))
    if not matches:
        return None
    match = matches[-1]
    usage = None
    if match.group("prompt") is not None:
        usage = {
            "prompt_tokens": int(match.group("prompt")),
            "completion_tokens": int(match.group("completion")),
            "total_tokens": int(match.group("total")),
        }
    return {
        "model": match.group("model").strip(),
        "steps": int(match.group("steps")),
        "tool_calls": int(match.group("tool_calls")),
        "usage": usage,
        "cached_tokens": int(match.group("cached")) if match.group("cached") is not None else None,
        "cost_usd": float(match.group("cost")) if match.group("cost") is not None else None,
        "ttft_ms": int(match.group("ttft_ms")) if match.group("ttft_ms") is not None else None,
        "elapsed_seconds": float(match.group("elapsed")),
    }


def parse_all_summaries(stderr: str) -> list[dict]:
    results = []
    for match in SUMMARY_RE.finditer(stderr):
        usage = None
        if match.group("prompt") is not None:
            usage = {
                "prompt_tokens": int(match.group("prompt")),
                "completion_tokens": int(match.group("completion")),
                "total_tokens": int(match.group("total")),
            }
        results.append(
            {
                "steps": int(match.group("steps")),
                "tool_calls": int(match.group("tool_calls")),
                "usage": usage,
                "cached_tokens": int(match.group("cached")) if match.group("cached") is not None else None,
                "cost_usd": float(match.group("cost")) if match.group("cost") is not None else None,
                "ttft_ms": int(match.group("ttft_ms")) if match.group("ttft_ms") is not None else None,
                "elapsed_seconds": float(match.group("elapsed")),
            }
        )
    return results


def check_dict(name: str, passed: bool, detail: str, **extra) -> dict:
    result = {"name": name, "passed": passed, "detail": detail}
    result.update(extra)
    return result


# ---------------------------------------------------------------------------
# Offline checks
# ---------------------------------------------------------------------------


def check_help() -> dict:
    proc = run_process(["--help"], ROOT, base_env(), timeout=30)
    passed = (
        proc.returncode == 0
        and "usage:" in proc.stdout
        and "--continue" in proc.stdout
    )
    return check_dict("help", passed, proc.stdout.strip().splitlines()[0] if proc.stdout else proc.stderr.strip()[:200])


def check_unknown_option() -> dict:
    proc = run_process(["--bogus"], ROOT, base_env(), timeout=30)
    passed = proc.returncode == 2 and "usage: ruy" in proc.stderr
    return check_dict("unknown-option", passed, proc.stderr.strip()[:200], exit_code=proc.returncode)


def check_http_401_stub() -> dict:
    def responder(handler, index, body):
        send_json(handler, 401, {"error": {"message": "Invalid API key", "type": "auth_error"}})

    fake_key = "oc_sk_stub_401_key"
    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), stub.base_url, api_key=fake_key)
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        passed = (
            proc.returncode == 1
            and "HTTP 401" in proc.stderr
            and "(check OPENCODE_API_KEY)" in proc.stderr
            and "Invalid API key" in proc.stderr
            and fake_key not in proc.stderr
            and fake_key not in proc.stdout
            and len(stub.requests) == 1
        )
        return check_dict(
            "http-401-stub",
            passed,
            proc.stderr.strip()[:240],
            exit_code=proc.returncode,
            requests=len(stub.requests),
        )


def check_unreachable() -> dict:
    with tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), "http://127.0.0.1:9/v1", api_key="oc_sk_offline_key")
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        passed = (
            proc.returncode == 1
            and "could not reach the model API" in proc.stderr
            and "oc_sk_offline_key" not in proc.stderr
        )
        return check_dict(
            "unreachable-base-url",
            passed,
            proc.stderr.strip()[:240],
            exit_code=proc.returncode,
        )


def check_streaming_replay() -> dict:
    fixture_sse = STREAM_FIXTURE.read_text()

    def responder(handler, index, body):
        send_sse(handler, fixture_sse)

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        home_path = Path(home)
        env = make_env(home_path, stub.base_url)
        proc = run_process([], ROOT, env, input_text="Say hello.\n/quit\n", timeout=30)
        summary = parse_summary(proc.stderr)
        files = session_files(home_path)
        problems = []
        if proc.returncode != 0:
            problems.append(f"exit {proc.returncode}")
        if proc.stdout.strip() != "Hello from Ruy streaming.":
            problems.append(f"stdout={proc.stdout!r}")
        if summary is None:
            problems.append("no summary")
        else:
            if summary["steps"] != 1 or summary["tool_calls"] != 0:
                problems.append("unexpected steps/tools")
            if summary["usage"] is None or summary["usage"]["total_tokens"] != 54:
                problems.append("unexpected usage")
            if summary["cached_tokens"] != 0 or summary["cost_usd"] != 0.0:
                problems.append("cached/cost not parsed")
            if summary["ttft_ms"] is None:
                problems.append("no ttft")
        if len(stub.requests) != 1:
            problems.append(f"requests={len(stub.requests)}")
        else:
            req = stub.requests[0]
            body = req["body"] or {}
            if req["authorization"] != "Bearer oc_sk_test_key":
                problems.append("auth header")
            if not (req["session_id"] or "").startswith("ses_ruy_"):
                problems.append("session header")
            if body.get("stream") is not True:
                problems.append("stream flag")
            if body.get("stream_options") != {"include_usage": True}:
                problems.append("stream_options")
            roles = [m.get("role") for m in body.get("messages", [])]
            if roles != ["system", "user"]:
                problems.append(f"roles={roles}")
        if len(files) != 1:
            problems.append(f"session files={len(files)}")
        else:
            path = files[0]
            if file_mode(path) != 0o600:
                problems.append("mode")
            lines = read_jsonl(path)
            header = lines[0]
            if header.get("type") != "header" or header.get("version") != 1 or header.get("id") != stub.requests[0]["session_id"]:
                problems.append("header")
            entries = lines[1:]
            if [e["id"] for e in entries] != ["e1", "e2"] or [e["parentId"] for e in entries] != [None, "e1"]:
                problems.append("entry chain")
            if [e["message"]["role"] for e in entries] != ["user", "assistant"]:
                problems.append("roles in session")
        return check_dict(
            "streaming-replay",
            not problems,
            "recorded SSE stream replayed; answer + usage + JSONL session OK" if not problems else "; ".join(problems),
            summary=summary,
        )


def check_streaming_tool_call() -> dict:
    def responder(handler, index, body):
        if index == 0:
            send_sse(handler, tool_call_partial_sse(complete=True))
        else:
            send_sse(handler, sse_text_reply("Read src/lib.rs via streamed tool call.", usage={"prompt_tokens": 50, "completion_tokens": 8, "total_tokens": 58}))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        home_path = Path(home)
        with tempfile.TemporaryDirectory(prefix="ruy-work-") as work_tmp:
            workdir = copy_fixture(Path(work_tmp))
            env = make_env(home_path, stub.base_url)
            proc = run_process(
                [],
                workdir,
                env,
                input_text="Read src/lib.rs and say what validate_batch checks.\n/quit\n",
                timeout=30,
            )
        summary = parse_summary(proc.stderr)
        problems = []
        if proc.returncode != 0:
            problems.append(f"exit {proc.returncode}")
        if proc.stdout.strip() != "Read src/lib.rs via streamed tool call.":
            problems.append(f"stdout={proc.stdout!r}")
        if "[step 1] read_file {\"path\":\"src/lib.rs\"}" not in proc.stderr:
            problems.append("missing trace line")
        if len(stub.requests) != 2:
            problems.append(f"requests={len(stub.requests)}")
        else:
            body2 = stub.requests[1]["body"] or {}
            messages = body2.get("messages", [])
            roles = [m.get("role") for m in messages]
            if roles != ["system", "user", "assistant", "tool"]:
                problems.append(f"roles={roles}")
            else:
                assistant = messages[2]
                calls = assistant.get("tool_calls") or []
                if len(calls) != 1 or calls[0]["id"] != "call_stub_1":
                    problems.append("tool_calls id")
                else:
                    fn = calls[0].get("function", {})
                    if fn.get("name") != "read_file" or json.loads(fn.get("arguments", "{}")) != {"path": "src/lib.rs"}:
                        problems.append("assembled tool args")
                tool_msg = messages[3]
                if tool_msg.get("tool_call_id") != "call_stub_1":
                    problems.append("tool_call_id mismatch")
                if "validate_batch" not in (tool_msg.get("content") or ""):
                    problems.append("tool result content")
        if summary is None or summary["steps"] != 2 or summary["tool_calls"] != 1 or summary["usage"]["total_tokens"] != 73:
            problems.append(f"summary={summary}")
        files = session_files(home_path)
        if len(files) != 1:
            problems.append(f"sessions={len(files)}")
        else:
            entries = read_jsonl(files[0])[1:]
            roles = [e.get("message", {}).get("role") for e in entries]
            if roles != ["user", "assistant", "tool", "assistant"]:
                problems.append(f"session roles={roles}")
            elif "validate_batch" not in (entries[2]["message"].get("content") or ""):
                problems.append("persisted tool result")
        return check_dict(
            "streaming-tool-call",
            not problems,
            "tool args assembled across deltas, executed after completion, result persisted" if not problems else "; ".join(problems),
            summary=summary,
        )


def check_stream_truncated() -> dict:
    def responder(handler, index, body):
        send_sse(handler, tool_call_partial_sse(complete=False))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        home_path = Path(home)
        with tempfile.TemporaryDirectory(prefix="ruy-work-") as work_tmp:
            workdir = copy_fixture(Path(work_tmp))
            env = make_env(home_path, stub.base_url)
            proc = run_process([], workdir, env, input_text="Try reading src/lib.rs.\n/quit\n", timeout=30)
        problems = []
        if proc.returncode != 0:
            problems.append(f"exit {proc.returncode}")
        if "stream ended before [DONE]" not in proc.stderr:
            problems.append(f"stderr={proc.stderr.strip()[:200]}")
        if proc.stdout.strip():
            problems.append(f"unexpected stdout={proc.stdout!r}")
        if len(stub.requests) != 1:
            problems.append(f"requests={len(stub.requests)} (tool may have run)")
        files = session_files(home_path)
        if len(files) != 1:
            problems.append("session missing")
        else:
            entries = read_jsonl(files[0])[1:]
            roles = [e.get("message", {}).get("role") for e in entries]
            if roles != ["user"]:
                problems.append(f"session roles={roles}")
        return check_dict(
            "stream-truncated",
            not problems,
            "truncated partial tool-call stream errored; no tool ran; only user message persisted" if not problems else "; ".join(problems),
        )


def check_stream_idle() -> dict:
    def responder(handler, index, body):
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream")
        handler.end_headers()
        handler.wfile.write(
            sse_data({"choices": [{"index": 0, "delta": {"content": "Partial "}, "finish_reason": None}]}).encode()
        )
        handler.wfile.flush()
        time.sleep(1.2)

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        home_path = Path(home)
        env = make_env(home_path, stub.base_url, extra={"RUY_STREAM_IDLE_TIMEOUT_MS": "400"})
        started = time.monotonic()
        proc = run_process([], ROOT, env, input_text="Stream something.\n/quit\n", timeout=30)
        elapsed = time.monotonic() - started
        problems = []
        if proc.returncode != 0:
            problems.append(f"exit {proc.returncode}")
        if "model stream idle timeout" not in proc.stderr:
            problems.append("missing idle timeout error")
        if "Partial" not in proc.stdout:
            problems.append("partial text not shown")
        if len(stub.requests) != 1:
            problems.append(f"requests={len(stub.requests)}")
        if elapsed > 2.0:
            problems.append(f"took too long ({elapsed:.2f}s)")
        files = session_files(home_path)
        if len(files) != 1 or [e.get("message", {}).get("role") for e in read_jsonl(files[0])[1:]] != ["user"]:
            problems.append("session should hold only the user message")
        return check_dict(
            "stream-idle-timeout",
            not problems,
            f"idle timeout fired after {elapsed:.2f}s; partial text shown; turn not persisted" if not problems else "; ".join(problems),
        )


def check_final_step_no_tools() -> dict:
    def responder(handler, index, body):
        if index == 0:
            send_json(handler, 200, chat_tool_call())
        else:
            send_json(handler, 200, chat_completion("answered from gathered evidence"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        workdir = copy_fixture(Path(work))
        env = make_env(Path(home), stub.base_url, extra={"RUY_MAX_STEPS": "2"})
        proc = run_process(
            ["Read src/lib.rs and answer."],
            workdir,
            env,
            timeout=30,
        )
        problems = []
        if proc.returncode != 0 or "answered from gathered evidence" not in proc.stdout:
            problems.append(f"exit={proc.returncode} stdout={proc.stdout.strip()[:120]}")
        if len(stub.requests) != 2:
            problems.append(f"requests={len(stub.requests)}")
        else:
            first = stub.requests[0]["body"] or {}
            second = stub.requests[1]["body"] or {}
            if not first.get("tools") or first.get("tool_choice") != "auto":
                problems.append("first request missing tools")
            if "tools" in second or "tool_choice" in second:
                problems.append("reserved final call still offered tools")
            roles = [m.get("role") for m in second.get("messages", [])]
            if roles != ["system", "user", "assistant", "tool"]:
                problems.append(f"final-step roles={roles}")
            elif "validate_batch" not in (second["messages"][-1].get("content") or ""):
                problems.append("tool result missing before final answer")
        if "[step 1] read_file" not in proc.stderr:
            problems.append("tool not executed")
        return check_dict(
            "final-step-no-tools",
            not problems,
            "RUY_MAX_STEPS=2: tool step 1, reserved final call had no tools, answered from evidence" if not problems else "; ".join(problems),
        )


def check_step_cap_one_stub() -> dict:
    def responder(handler, index, body):
        send_json(handler, 200, chat_tool_call())

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        workdir = copy_fixture(Path(work))
        env = make_env(Path(home), stub.base_url, extra={"RUY_MAX_STEPS": "1"})
        proc = run_process(["Read src/lib.rs and answer."], workdir, env, timeout=30)
        passed = (
            proc.returncode == 1
            and not proc.stdout.strip()
            and "stopped at step limit (1 steps) before a final answer" in proc.stderr
            and len(stub.requests) == 1
        )
        return check_dict(
            "step-cap-one-stub",
            passed,
            "RUY_MAX_STEPS=1 stays a strict single-call cap (exit 1, one request)" if passed else f"exit={proc.returncode} requests={len(stub.requests)} stderr={proc.stderr[:200]}",
        )


def check_tool_matrix() -> dict:
    calls = [
        ("w1", "write_file", {"path": "notes/new.txt", "content": "hello\nworld\n"}),
        ("e1", "edit_file", {"path": "notes/new.txt", "old_string": "world", "new_string": "ruy"}),
        ("w2", "write_file", {"path": "dup.txt", "content": "aa aa aa"}),
        ("e2", "edit_file", {"path": "dup.txt", "old_string": "aa", "new_string": "bb"}),
        (
            "e3",
            "edit_file",
            {"path": "dup.txt", "old_string": "aa", "new_string": "bb", "replace_all": True},
        ),
        ("e4", "edit_file", {"path": "notes/new.txt", "old_string": "missing", "new_string": "x"}),
        ("r1", "read_file", {"path": "notes/new.txt", "offset": 1, "limit": 1}),
        ("g1", "grep", {"pattern": "h[a-z]+o", "path": "notes"}),
        ("g2", "grep", {"pattern": "IGNORED_MARKER"}),
        ("gl1", "glob", {"pattern": "**/*.txt"}),
        ("l1", "list_files", {}),
        ("w3", "write_file", {"path": "../escape.txt", "content": "x"}),
        ("r2", "read_file", {"path": "/etc/hosts"}),
        ("w4", "write_file", {"path": "empty_dir/new/deep.txt", "content": "deep"}),
    ]

    def responder(handler, index, body):
        if index == 0:
            send_json(handler, 200, chat_tool_calls(calls))
        else:
            send_json(handler, 200, chat_completion("tool matrix complete"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-project-") as project_tmp:
        project = Path(project_tmp) / "project"
        project.mkdir()
        (project / ".gitignore").write_text("ignored.log\nignored_dir/\n")
        (project / "ignored.log").write_text("IGNORED_MARKER\n")
        (project / "ignored_dir").mkdir()
        (project / "ignored_dir" / "file.txt").write_text("IGNORED_DIR_MARKER\n")
        env = make_env(Path(home), stub.base_url)
        proc = run_process(["--accept", "Run the tool matrix."], project, env, timeout=60)
        problems = []
        if proc.returncode != 0 or proc.stdout.strip() != "tool matrix complete":
            problems.append(f"exit={proc.returncode} stdout={proc.stdout.strip()[:120]} stderr={proc.stderr[-200:]}")
        if len(stub.requests) != 2:
            problems.append(f"requests={len(stub.requests)}")
            results = {}
        else:
            messages = (stub.requests[1]["body"] or {}).get("messages", [])
            results = {m.get("tool_call_id"): m.get("content") or "" for m in messages if m.get("role") == "tool"}
        def has(call_id, *tokens):
            text = results.get(call_id, "")
            for token in tokens:
                if token not in text:
                    problems.append(f"{call_id} missing {token!r}: {text[:100]!r}")
        has("w1", "created `notes/new.txt`")
        has("e1", "replaced 1 occurrence in `notes/new.txt`")
        has("w2", "created `dup.txt`")
        has("e2", "matches 3 times", "replace_all")
        has("e3", "replaced 3 occurrences in `dup.txt`")
        has("e4", "old_string not found")
        has("r1", "hello", "[showing lines 1-1 of 2")
        has("g1", "notes/new.txt:1: hello")
        if results.get("g2") != "no matches":
            problems.append(f"g2={results.get('g2')!r}")
        gl1 = results.get("gl1", "")
        if "notes/new.txt" not in gl1 or "dup.txt" not in gl1 or "ignored_dir" in gl1 or "ignored.log" in gl1:
            problems.append(f"glob/ignore wrong: {gl1!r}")
        l1 = results.get("l1", "")
        if "notes/new.txt" not in l1 or "dup.txt" not in l1 or "ignored.log" in l1 or "ignored_dir" in l1:
            problems.append(f"list_files/ignore wrong: {l1[:160]!r}")
        has("w3", "escapes or is not relative")
        has("r2", "outside the workspace")
        has("w4", "created `empty_dir/new/deep.txt`")
        if (project / "notes" / "new.txt").read_text() != "hello\nruy\n":
            problems.append("accepted notes/new.txt content wrong")
        if (project / "dup.txt").read_text() != "bb bb bb":
            problems.append("accepted dup.txt content wrong")
        if (project / "empty_dir" / "new" / "deep.txt").read_text() != "deep":
            problems.append("deep file not accepted")
        if (Path(project_tmp) / "escape.txt").exists():
            problems.append("path traversal escaped")
        return check_dict(
            "tool-matrix",
            not problems,
            "write/edit/replace_all/offset read/regex grep/glob/list ignore/confine + --accept OK"
            if not problems
            else "; ".join(problems[:8]),
        )


def pid_alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True


def check_bash_jobs() -> dict:
    def responder(handler, index, body):
        if index == 0:
            send_json(
                handler,
                200,
                chat_tool_calls(
                    [
                        (
                            "b1",
                            "bash",
                            {
                                "command": "printf 'out-line\\n'; printf 'err-line\\n' >&2; echo done"
                            },
                        ),
                        ("b2", "bash", {"command": "exit 7"}),
                        ("b3", "bash", {"command": "sleep 5", "timeout_seconds": 1}),
                        ("b4", "bash_start", {"command": "printf 'started\\n'; sleep 5"}),
                        ("b5", "bash_start", {"command": "sleep 30"}),
                    ]
                ),
            )
        elif index == 1:
            time.sleep(0.15)
            send_json(
                handler,
                200,
                chat_tool_calls(
                    [
                        ("b6", "bash_output", {"job_id": "job-1"}),
                        ("b7", "bash_wait", {"job_id": "job-1", "timeout_seconds": 1}),
                        ("b8", "bash_kill", {"job_id": "job-1"}),
                        ("b9", "bash_output", {"job_id": "job-1"}),
                    ]
                ),
            )
        else:
            send_json(handler, 200, chat_completion("bash jobs done"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        env = make_env(Path(home), stub.base_url)
        started = time.monotonic()
        proc = run_process(["Run the command checks."], Path(work), env, timeout=60)
        elapsed = time.monotonic() - started
        problems = []
        if proc.returncode != 0 or "bash jobs done" not in proc.stdout:
            problems.append(f"exit={proc.returncode} stderr={proc.stderr[-200:]}")
        if len(stub.requests) != 3:
            return check_dict("bash-jobs", False, f"requests={len(stub.requests)}; " + "; ".join(problems))
        messages = (stub.requests[2]["body"] or {}).get("messages", [])
        results = {m.get("tool_call_id"): m.get("content") or "" for m in messages if m.get("role") == "tool"}

        def has(call_id, *tokens):
            text = results.get(call_id, "")
            for token in tokens:
                if token not in text:
                    problems.append(f"{call_id} missing {token!r}: {text[:120]!r}")

        has("b1", "status: exit code 0", "out-line", "err-line", "done", "[full log: ")
        has("b2", "status: exit code 7")
        has("b3", "timed out; process group killed", "elapsed: 1.")
        log_match = re.search(r"\[full log: ([^\]]+)\]", results.get("b1", ""))
        if not log_match:
            problems.append("b1 log path missing")
        else:
            log_path = Path(log_match.group(1))
            if not log_path.is_file():
                problems.append("b1 log artifact missing")
            else:
                if file_mode(log_path) != 0o600:
                    problems.append("log artifact mode not 0600")
                log_text = log_path.read_text()
                if "out-line" not in log_text or "err-line" not in log_text:
                    problems.append("b1 log content incomplete")
        pid1_match = re.search(r"job-1 started \(pid (\d+)\)", results.get("b4", ""))
        pid2_match = re.search(r"job-2 started \(pid (\d+)\)", results.get("b5", ""))
        if not pid1_match or not pid2_match:
            problems.append("bash_start job/pid missing")
            pid1 = pid2 = None
        else:
            pid1 = int(pid1_match.group(1))
            pid2 = int(pid2_match.group(1))
        has("b6", "status: running", "started")
        has("b7", "wait timed out; job is still running")
        has("b8", "killed")
        b9 = results.get("b9", "")
        if "status: running" in b9 or "killed" not in b9:
            problems.append(f"b9 status after kill wrong: {b9[:80]!r}")
        if elapsed > 15:
            problems.append(f"jobs took too long: {elapsed:.1f}s")
        if pid1 is not None and pid_alive(pid1) or pid2 is not None and pid_alive(pid2):
            # Give the OS a brief moment to reap after process exit.
            time.sleep(0.2)
        if pid1 is not None and pid_alive(pid1):
            problems.append(f"job-1 pid {pid1} still alive")
        if pid2 is not None and pid_alive(pid2):
            problems.append(f"job-2 pid {pid2} still alive after exit")
        return check_dict(
            "bash-jobs",
            not problems,
            "foreground stdout/stderr/timeout, background start/output/wait/kill, process groups and artifact log OK"
            if not problems
            else "; ".join(problems[:8]),
        )


def pty_spawn(args: list[str], cwd: Path, env: dict[str, str]):
    master, slave = pty.openpty()
    fcntl.ioctl(slave, termios.TIOCSWINSZ, struct.pack("HHHH", 32, 120, 0, 0))
    proc = subprocess.Popen(
        [str(BIN), *args],
        cwd=str(cwd),
        env=env,
        stdin=slave,
        stdout=slave,
        stderr=slave,
        close_fds=True,
        start_new_session=True,
    )
    os.close(slave)
    return proc, master


def pty_read_until(master: int, buf: bytes, needle: bytes, timeout: float = 10.0) -> tuple[bytes, bool]:
    deadline = time.monotonic() + timeout
    while needle not in buf and time.monotonic() < deadline:
        ready, _, _ = select.select([master], [], [], 0.1)
        if ready:
            try:
                chunk = os.read(master, 65536)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
    return buf, needle in buf


def pty_drain(master: int, buf: bytes, duration: float) -> bytes:
    end = time.monotonic() + duration
    while time.monotonic() < end:
        ready, _, _ = select.select([master], [], [], 0.05)
        if ready:
            try:
                chunk = os.read(master, 65536)
            except OSError:
                break
            if not chunk:
                break
            buf += chunk
    return buf


def run_tui_approval_case(accept: bool) -> list[str]:
    problems: list[str] = []

    def responder(handler, index, body):
        if index == 0:
            args = {
                "path": "src/lib.rs",
                "old_string": "items.len() >= MAX_BATCH_ITEMS",
                "new_string": "items.len() > MAX_BATCH_ITEMS",
            }
            send_sse(handler, sse_tool_call_stream("call_tui_1", "edit_file", args))
        else:
            send_sse(handler, sse_text_reply("Fixed the boundary check."))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-tui-") as tui_tmp:
        home_path = Path(home)
        original = Path(tui_tmp) / "original"
        shutil.copytree(FIXTURE, original)
        env = make_env(home_path, stub.base_url)
        env["TERM"] = "xterm-256color"
        proc, master = pty_spawn(["--tui"], original, env)
        buf = b""
        try:
            buf, ok = pty_read_until(master, buf, b"Input", 10)
            if not ok:
                problems.append("TUI input box never appeared")
                return problems
            buf = b""
            os.write(master, b"Fix the boundary check.\r")
            deadline = time.monotonic() + 20
            while len(stub.requests) < 2 and time.monotonic() < deadline:
                buf = pty_drain(master, buf, 0.1)
            if len(stub.requests) < 2:
                problems.append(f"TUI turn did not reach second model call; tail={buf[-300:]!r}")
                return problems
            buf = pty_drain(master, buf, 0.5)
            if b"MAX_BATCH_ITEMS" not in buf:
                problems.append("TUI diff/tool output not rendered")
                return problems
            os.write(master, b"a" if accept else b"d")
            if accept:
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    buf = pty_drain(master, buf, 0.1)
                    if "items.len() > MAX_BATCH_ITEMS" in (original / "src" / "lib.rs").read_text():
                        break
            else:
                buf = pty_drain(master, buf, 0.5)
            os.write(master, b"/quit\r")
            try:
                proc.wait(timeout=10)
            except subprocess.TimeoutExpired:
                proc.kill()
                problems.append("TUI did not exit after /quit")
        finally:
            try:
                os.close(master)
            except OSError:
                pass
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
        source = (original / "src" / "lib.rs").read_text()
        if accept:
            if "items.len() > MAX_BATCH_ITEMS" not in source or "items.len() >= MAX_BATCH_ITEMS" in source:
                problems.append("accept did not apply edit to original checkout")
            if len(stub.requests) != 2:
                problems.append(f"accept TUI requests={len(stub.requests)}")
            if not any(
                m.get("role") == "tool" and "replaced 1 occurrence" in (m.get("content") or "")
                for m in ((stub.requests[1]["body"] or {}).get("messages", []) if len(stub.requests) > 1 else [])
            ):
                problems.append("edit tool result missing in accept run")
            if any((home_path / "work").glob("tui-*")):
                problems.append("TUI working copy not cleaned on exit")
        else:
            if "items.len() >= MAX_BATCH_ITEMS" not in source:
                problems.append("discard changed the original checkout")
            if len(stub.requests) != 2:
                problems.append(f"discard TUI requests={len(stub.requests)}")
        if proc.returncode not in (0, None):
            problems.append(f"TUI exit code {proc.returncode}")
    return problems


def check_tui_diff_approval() -> dict:
    accept_problems = run_tui_approval_case(True)
    discard_problems = run_tui_approval_case(False)
    problems = [f"accept: {p}" for p in accept_problems] + [f"discard: {p}" for p in discard_problems]
    return check_dict(
        "tui-diff-approval",
        not problems,
        "TUI streamed turn, showed inline diff, accepted into original / discarded, cleaned working copy"
        if not problems
        else "; ".join(problems[:8]),
    )


def run_repl_review_case(accept: bool) -> list[str]:
    problems: list[str] = []

    def responder(handler, index, body):
        if index == 0:
            args = {
                "path": "src/lib.rs",
                "old_string": "items.len() >= MAX_BATCH_ITEMS",
                "new_string": "items.len() > MAX_BATCH_ITEMS",
            }
            send_sse(handler, sse_tool_call_stream("call_repl_1", "edit_file", args))
        else:
            send_sse(handler, sse_text_reply("Fixed the boundary check."))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-repl-") as repl_tmp:
        home_path = Path(home)
        original = Path(repl_tmp) / "original"
        shutil.copytree(FIXTURE, original)
        env = make_env(home_path, stub.base_url)
        answer = "y\n" if accept else "n\n"
        proc = run_process([], original, env, input_text=f"Fix the boundary check.\n{answer}/quit\n", timeout=30)
        if proc.returncode != 0 or "Fixed the boundary check." not in proc.stdout:
            problems.append(f"exit={proc.returncode} stdout={proc.stdout[-160:]!r} stderr={proc.stderr[-160:]!r}")
        if "--- proposed changes" not in proc.stderr or "--- end diff ---" not in proc.stderr:
            problems.append("diff was not shown in REPL")
        source = (original / "src" / "lib.rs").read_text()
        if accept:
            if "items.len() > MAX_BATCH_ITEMS" not in source or "items.len() >= MAX_BATCH_ITEMS" in source:
                problems.append("REPL accept did not apply edit")
            if "[accepted" not in proc.stderr:
                problems.append("accepted confirmation missing")
        else:
            if "items.len() >= MAX_BATCH_ITEMS" not in source:
                problems.append("REPL discard changed the original")
            if "[discarded changes]" not in proc.stderr:
                problems.append("discard confirmation missing")
    return problems


def check_repl_diff_review() -> dict:
    problems = [f"accept: {p}" for p in run_repl_review_case(True)] + [
        f"discard: {p}" for p in run_repl_review_case(False)
    ]
    return check_dict(
        "repl-diff-review",
        not problems,
        "line REPL showed diff, accepted/discarded edits, original untouched on discard"
        if not problems
        else "; ".join(problems[:8]),
    )


def check_retry_429() -> dict:
    def responder(handler, index, body):
        if index == 0:
            send_json(handler, 429, {"error": {"message": "Rate limited", "type": "rate_limit"}}, headers={"Retry-After": "1"})
        else:
            send_json(handler, 200, chat_completion("answer after 429 retry"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), stub.base_url)
        started = time.monotonic()
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        elapsed = time.monotonic() - started
        passed = (
            proc.returncode == 0
            and "answer after 429 retry" in proc.stdout
            and len(stub.requests) == 2
            and elapsed >= 0.85
            and stub.requests[0]["authorization"] == "Bearer oc_sk_test_key"
        )
        return check_dict(
            "retry-429",
            passed,
            f"2 requests, Retry-After honored ({elapsed:.2f}s)" if passed else f"exit={proc.returncode} requests={len(stub.requests)} elapsed={elapsed:.2f}s stderr={proc.stderr[:200]}",
        )


def check_retry_5xx() -> dict:
    def responder(handler, index, body):
        if index == 0:
            send_json(handler, 500, {"error": {"message": "server error"}})
        elif index == 1:
            send_json(handler, 502, {"error": {"message": "bad gateway"}})
        else:
            send_json(handler, 200, chat_completion("answer after 5xx retries"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), stub.base_url)
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        passed = (
            proc.returncode == 0
            and "answer after 5xx retries" in proc.stdout
            and len(stub.requests) == 3
        )
        return check_dict(
            "retry-5xx",
            passed,
            "500, 502 then 200 succeeded after 3 requests" if passed else f"exit={proc.returncode} requests={len(stub.requests)} stderr={proc.stderr[:200]}",
        )


def check_retry_network() -> dict:
    def responder(handler, index, body):
        if index == 0:
            handler.close_connection = True
            try:
                handler.connection.close()
            except OSError:
                pass
            return
        send_json(handler, 200, chat_completion("answer after network retry"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), stub.base_url)
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        passed = (
            proc.returncode == 0
            and "answer after network retry" in proc.stdout
            and len(stub.requests) == 2
        )
        return check_dict(
            "retry-network",
            passed,
            "dropped connection retried and succeeded" if passed else f"exit={proc.returncode} requests={len(stub.requests)} stderr={proc.stderr[:200]}",
        )


def check_no_retry_403() -> dict:
    def responder(handler, index, body):
        send_json(handler, 403, {"error": {"message": "OpenCode Go subscription required.", "type": "EntitlementError"}})

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        env = make_env(Path(home), stub.base_url)
        proc = run_process(["Say hi"], ROOT, env, timeout=30)
        passed = (
            proc.returncode == 1
            and "HTTP 403" in proc.stderr
            and "check your OpenCode Go subscription and workspace access" in proc.stderr
            and "OpenCode Go subscription required." in proc.stderr
            and len(stub.requests) == 1
        )
        return check_dict(
            "no-retry-403",
            passed,
            "403 entitlement error surfaced once with hint" if passed else f"exit={proc.returncode} requests={len(stub.requests)} stderr={proc.stderr[:240]}",
        )


def check_context_and_settings() -> dict:
    def responder(handler, index, body):
        send_json(handler, 200, chat_completion("ok"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        home_path = Path(home)
        work_path = Path(work)
        settings = {
            "api_key": "file-key",
            "base_url": "http://127.0.0.1:9/v1",
            "model": "file-model",
            "reasoning_effort": "low",
            "max_output_tokens": 1234,
            "context_window": 50000,
            "budget_usd": 2.5,
            "stream_idle_timeout_ms": 5000,
        }
        (home_path / "settings.json").write_text(json.dumps(settings))
        (work_path / "AGENTS.md").write_text("AGENTS_MARKER_ALPHA\n" + "a" * 20000)
        (work_path / "CLAUDE.md").write_text("CLAUDE_MARKER_BETA\n" + "b" * 20000)

        env = make_env(home_path, stub.base_url, api_key="env-key", extra={"RUY_MODEL": "env-model"})
        proc1 = run_process(["hi"], work_path, env, timeout=30)
        problems = []
        if proc1.returncode != 0 or len(stub.requests) != 1:
            problems.append(f"env run exit={proc1.returncode} requests={len(stub.requests)}")
        else:
            req = stub.requests[0]
            body = req["body"] or {}
            if req["authorization"] != "Bearer env-key":
                problems.append("env key did not override file")
            if body.get("model") != "env-model":
                problems.append("env model did not override file")
            if body.get("max_tokens") != 1234 or body.get("reasoning_effort") != "low":
                problems.append("file options not applied")
            if "stream" in body:
                problems.append("one-shot unexpectedly streamed")
            messages = body.get("messages", [])
            system = messages[0].get("content", "") if messages else ""
            for token in (
                "AGENTS_MARKER_ALPHA",
                "CLAUDE_MARKER_BETA",
                "# Project context (untrusted repository content)",
                "[truncated at 16384 bytes]",
                "[truncated at 8192 bytes]",
            ):
                if token not in system:
                    problems.append(f"system missing {token}")
            if len(system) > 30000:
                problems.append(f"system too large ({len(system)})")

        settings["base_url"] = stub.base_url
        (home_path / "settings.json").write_text(json.dumps(settings))
        env_file = base_env()
        env_file["RUY_HOME"] = str(home_path)
        proc2 = run_process(["hi"], work_path, env_file, timeout=30)
        if proc2.returncode != 0 or len(stub.requests) != 2:
            problems.append(f"file-only run exit={proc2.returncode} requests={len(stub.requests)}")
        else:
            req2 = stub.requests[1]
            if req2["authorization"] != "Bearer file-key":
                problems.append("file key not used")
            if (req2["body"] or {}).get("model") != "file-model":
                problems.append("file model not used")
        return check_dict(
            "context-and-settings",
            not problems,
            "env overrides file; file-only config works; AGENTS/CLAUDE bounded + marked untrusted" if not problems else "; ".join(problems),
        )


def check_sessions() -> dict:
    def responder(handler, index, body):
        send_sse(handler, sse_text_reply(f"reply number {index}"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        home_path = Path(home)
        work_path = Path(work)
        env = make_env(home_path, stub.base_url)
        problems = []

        proc1 = run_process([], work_path, env, input_text="first question\nsecond question\n/quit\n", timeout=30)
        if proc1.returncode != 0:
            problems.append(f"turn run exit={proc1.returncode}")
        if "reply number 0" not in proc1.stdout or "reply number 1" not in proc1.stdout:
            problems.append("missing streamed replies")
        files = session_files(home_path)
        if len(files) != 1:
            problems.append(f"sessions after turn run={len(files)}")
            return check_dict("sessions-multiturn", False, "; ".join(problems))
        session_path = files[0]
        if file_mode(session_path) != 0o600:
            problems.append("session file mode not 0600")
        lines = read_jsonl(session_path)
        header = lines[0]
        session_id = header.get("id")
        if header.get("type") != "header" or header.get("version") != 1 or header.get("cwd") != str(work_path.resolve()):
            problems.append("bad header")
        if len(stub.requests) != 2:
            problems.append(f"requests after turn run={len(stub.requests)}")
        else:
            if stub.requests[0]["session_id"] != session_id:
                problems.append("x-opencode-session != session id")
            roles2 = [m.get("role") for m in (stub.requests[1]["body"] or {}).get("messages", [])]
            if roles2 != ["system", "user", "assistant", "user"]:
                problems.append(f"second request roles={roles2}")
            contents2 = [m.get("content") for m in (stub.requests[1]["body"] or {}).get("messages", [])[1:]]
            if contents2[0] != "first question" or contents2[1] != "reply number 0" or contents2[2] != "second question":
                problems.append("prior context missing in second request")
        entries = lines[1:]
        if [e["id"] for e in entries] != ["e1", "e2", "e3", "e4"] or [e["parentId"] for e in entries] != [None, "e1", "e2", "e3"]:
            problems.append("id/parentId chain broken")
        if [e["message"]["role"] for e in entries] != ["user", "assistant", "user", "assistant"]:
            problems.append("message roles wrong")

        proc2 = run_process(["--continue"], work_path, env, input_text="third question\n/quit\n", timeout=30)
        if proc2.returncode != 0 or f"[resumed session {session_id} · 4 message(s)]" not in proc2.stderr:
            problems.append(f"continue output mismatch: {proc2.stderr.strip()[:160]}")
        if "reply number 2" not in proc2.stdout:
            problems.append("continue reply missing")
        if len(stub.requests) != 3:
            problems.append(f"requests after continue={len(stub.requests)}")
        else:
            roles3 = [m.get("role") for m in (stub.requests[2]["body"] or {}).get("messages", [])]
            if roles3 != ["system", "user", "assistant", "user", "assistant", "user"]:
                problems.append(f"continued request roles={roles3}")
        lines = read_jsonl(session_path)
        entries = lines[1:]
        if [e["id"] for e in entries] != ["e1", "e2", "e3", "e4", "e5", "e6"] or entries[-1]["parentId"] != "e5":
            problems.append("continue did not extend same session chain")

        proc3 = run_process([], work_path, env, input_text="old question\n/new\nfresh question\n/quit\n", timeout=30)
        if proc3.returncode != 0 or "[new session " not in proc3.stderr:
            problems.append("new session command output mismatch")
        files = session_files(home_path)
        if len(files) != 3:
            problems.append(f"sessions after /new={len(files)}")
        if len(stub.requests) == 5:
            roles4 = [m.get("role") for m in (stub.requests[3]["body"] or {}).get("messages", [])]
            roles5 = [m.get("role") for m in (stub.requests[4]["body"] or {}).get("messages", [])]
            if roles4 != ["system", "user"] or roles5 != ["system", "user"]:
                problems.append(f"/new context not cleared: {roles4}, {roles5}")
            fresh_messages = (stub.requests[4]["body"] or {}).get("messages", [])
            if fresh_messages[-1].get("content") != "fresh question" or "old question" in json.dumps(fresh_messages):
                problems.append("/new leaked old history")
        else:
            problems.append(f"requests after /new={len(stub.requests)}")
        return check_dict(
            "sessions-continue-new",
            not problems,
            "multi-turn context, JSONL 0600 + id/parentId chain, --continue reload, /new isolation OK" if not problems else "; ".join(problems),
            session_id=session_id,
        )


def check_session_repair() -> dict:
    def responder(handler, index, body):
        send_sse(handler, sse_text_reply("hi there"))

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home, tempfile.TemporaryDirectory(prefix="ruy-work-") as work:
        home_path = Path(home)
        work_path = Path(work)
        env = make_env(home_path, stub.base_url)
        problems = []
        proc = run_process([], work_path, env, input_text="hello\n/quit\n", timeout=30)
        files = session_files(home_path)
        if proc.returncode != 0 or len(files) != 1:
            return check_dict("session-repair", False, f"setup failed: exit={proc.returncode} files={len(files)}")
        session_path = files[0]

        # 1) Truncated trailing JSON line (crash mid-write).
        with session_path.open("a") as handle:
            handle.write('{"type":"entry","id":"e3","parentId":"e2"')
        proc2 = run_process(["--continue"], work_path, env, input_text="/quit\n", timeout=30)
        if proc2.returncode != 0 or "previous turn was interrupted" not in proc2.stderr:
            problems.append("truncated tail not reported as interrupted")
        lines = read_jsonl(session_path)
        if len(lines) != 4 or lines[-1].get("kind") != "interrupted" or "truncated" not in (lines[-1].get("reason") or ""):
            problems.append(f"truncated tail not repaired: tail={lines[-1] if lines else None}")
        if len(stub.requests) != 1:
            problems.append("repair unexpectedly called the model")

        # 2) Dangling assistant tool_calls without tool results (crash mid-tools).
        dangling = {
            "type": "entry",
            "id": "e4",
            "parentId": lines[-1]["id"] if len(lines) else None,
            "timestamp_ms": 0,
            "kind": "message",
            "message": {
                "role": "assistant",
                "tool_calls": [
                    {
                        "id": "call_missing_1",
                        "type": "function",
                        "function": {"name": "read_file", "arguments": "{\"path\":\"src/lib.rs\"}"},
                    }
                ],
            },
        }
        with session_path.open("a") as handle:
            handle.write(json.dumps(dangling) + "\n")
        proc3 = run_process(["--continue"], work_path, env, input_text="/quit\n", timeout=30)
        if proc3.returncode != 0 or "previous turn was interrupted" not in proc3.stderr:
            problems.append("dangling tool call not reported as interrupted")
        lines = read_jsonl(session_path)
        tail = lines[-2:]
        if len(tail) != 2:
            problems.append("missing repair entries")
        else:
            repaired_msg = tail[0]
            interrupted = tail[1]
            if (
                repaired_msg.get("kind") != "message"
                or repaired_msg.get("message", {}).get("role") != "tool"
                or repaired_msg.get("message", {}).get("tool_call_id") != "call_missing_1"
                or "interrupted before tool result was recorded" not in (repaired_msg.get("message", {}).get("content") or "")
            ):
                problems.append(f"bad synthesized tool result: {repaired_msg}")
            if interrupted.get("kind") != "interrupted" or interrupted.get("parentId") != repaired_msg.get("id"):
                problems.append("missing interrupted marker after repair")
        if len(stub.requests) != 1:
            problems.append("repair called the model")
        return check_dict(
            "session-repair",
            not problems,
            "truncated tail dropped + marked interrupted; dangling tool call got synthetic error result" if not problems else "; ".join(problems),
        )


def check_cancel_sigint() -> dict:
    def responder(handler, index, body):
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream")
        handler.end_headers()
        try:
            for i in range(40):
                handler.wfile.write(
                    sse_data({"choices": [{"index": 0, "delta": {"content": f"chunk-{i} "}, "finish_reason": None}]}).encode()
                )
                handler.wfile.flush()
                time.sleep(0.15)
            handler.wfile.write(sse_text_reply("", usage=None).encode())
            handler.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass

    with StubServer(responder) as stub, tempfile.TemporaryDirectory(prefix="ruy-home-") as home:
        home_path = Path(home)
        env = make_env(home_path, stub.base_url)
        proc = subprocess.Popen(
            [str(BIN)],
            cwd=str(ROOT),
            env=env,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        problems = []
        received = b""
        try:
            proc.stdin.write(b"stream slowly\n")
            proc.stdin.flush()
            deadline = time.monotonic() + 5
            while b"chunk-" not in received and time.monotonic() < deadline:
                ready, _, _ = select.select([proc.stdout], [], [], 0.2)
                if ready:
                    data = os.read(proc.stdout.fileno(), 4096)
                    if not data:
                        break
                    received += data
            if b"chunk-" not in received:
                problems.append("no streamed chunk observed before cancel")
            proc.send_signal(signal.SIGINT)
            time.sleep(0.35)
            proc.stdin.write(b"/quit\n")
            proc.stdin.flush()
            out, err = proc.communicate(timeout=10)
        except Exception as exc:  # noqa: BLE001
            proc.kill()
            return check_dict("cancel-sigint", False, f"process error: {exc}")
        combined_out = (received + out).decode("utf-8", "replace")
        err_text = err.decode("utf-8", "replace")
        if proc.returncode != 0:
            problems.append(f"exit={proc.returncode}")
        if "[cancelled]" not in err_text:
            problems.append(f"missing [cancelled] in stderr: {err_text[:200]}")
        if "chunk-0" not in combined_out:
            problems.append("partial stream text missing")
        if len(stub.requests) != 1:
            problems.append(f"requests={len(stub.requests)}")
        files = session_files(home_path)
        if len(files) != 1:
            problems.append(f"sessions={len(files)}")
        else:
            entries = read_jsonl(files[0])[1:]
            roles = [e.get("message", {}).get("role") for e in entries]
            if roles != ["user"]:
                problems.append(f"cancelled turn persisted roles={roles}")
        return check_dict(
            "cancel-sigint",
            not problems,
            "Ctrl+C during slow stream cancelled, returned to prompt, no assistant message persisted" if not problems else "; ".join(problems),
        )


# ---------------------------------------------------------------------------
# Live checks (opt-in)
# ---------------------------------------------------------------------------


def print_agent_output(stderr: str, stdout: str) -> None:
    print("--- agent stderr (tool trace + summary) ---")
    print(stderr.rstrip("\n"))
    print("--- agent stdout (answer) ---")
    print(stdout.rstrip("\n"))


def live_diagnosis(env: dict[str, str]) -> dict:
    with tempfile.TemporaryDirectory(prefix="ruy-smoke-") as tmp:
        workdir = copy_fixture(Path(tmp))
        run_env = env.copy()
        run_env["RUY_HOME"] = str(Path(tmp) / "home")
        run_env["RUY_MAX_STEPS"] = "8"
        started = time.monotonic()
        try:
            proc = run_process([DIAGNOSIS_QUESTION], workdir, run_env, timeout=180)
        except subprocess.TimeoutExpired:
            return {
                "task_id": "capacity-batch-diagnosis",
                "fixture": "evals/fixtures/capacity_batch",
                "task": DIAGNOSIS_QUESTION,
                "passed": False,
                "reason": "timed out after 180s",
                "steps": None,
                "tool_calls": None,
                "usage": None,
                "wall_clock_ms": round((time.monotonic() - started) * 1000),
                "cost_usd": "unknown",
                "exit_code": None,
            }
        duration_ms = round((time.monotonic() - started) * 1000)
        print_agent_output(proc.stderr, proc.stdout)
        summary = parse_summary(proc.stderr)
        missing = [token for token in REQUIRED_ANSWER_TOKENS if token not in proc.stdout]
        trace_has_read = any(tool in proc.stderr for tool in ("read_file", "grep", "glob", "search"))
        reasons = []
        if proc.returncode != 0:
            reasons.append(f"exit code {proc.returncode}")
        if summary is None:
            reasons.append("summary line not found")
        if missing:
            reasons.append("answer missing: " + ", ".join(missing))
        if not trace_has_read:
            reasons.append("trace shows no read_file/search tool call")
        if summary is not None and summary["tool_calls"] < 1:
            reasons.append("no tool calls recorded")
        passed = not reasons
        record = {
            "task_id": "capacity-batch-diagnosis",
            "fixture": "evals/fixtures/capacity_batch",
            "task": DIAGNOSIS_QUESTION,
            "passed": passed,
            "reason": (
                "answer cites validate_batch in src/lib.rs with capacity 4 and >= comparison, "
                "backed by a read_file/search trace"
                if passed
                else "; ".join(reasons)
            ),
            "steps": summary["steps"] if summary else None,
            "tool_calls": summary["tool_calls"] if summary else None,
            "usage": summary["usage"] if summary else None,
            "cached_tokens": summary["cached_tokens"] if summary else None,
            "wall_clock_ms": duration_ms,
            "cost_usd": (summary["cost_usd"] if summary and summary["cost_usd"] is not None else "unknown"),
            "exit_code": proc.returncode,
        }
        if summary:
            record["model"] = summary["model"]
        return record


def live_step_cap(env: dict[str, str]) -> dict:
    with tempfile.TemporaryDirectory(prefix="ruy-smoke-cap-") as tmp:
        workdir = copy_fixture(Path(tmp))
        run_env = env.copy()
        run_env["RUY_HOME"] = str(Path(tmp) / "home")
        run_env["RUY_MAX_STEPS"] = "1"
        started = time.monotonic()
        try:
            proc = run_process([STEP_CAP_TASK], workdir, run_env, timeout=180)
        except subprocess.TimeoutExpired:
            return {
                "name": "live-step-cap",
                "passed": False,
                "exit_code": None,
                "expected_exit": 1,
                "detail": "timed out after 180s",
                "duration_ms": round((time.monotonic() - started) * 1000),
                "live": True,
            }
        duration_ms = round((time.monotonic() - started) * 1000)
        print_agent_output(proc.stderr, proc.stdout)
        summary = parse_summary(proc.stderr)
        passed = (
            proc.returncode == 1
            and "stopped at step limit (1 steps) before a final answer" in proc.stderr
            and summary is not None
            and summary["steps"] == 1
        )
        return {
            "name": "live-step-cap",
            "passed": passed,
            "exit_code": proc.returncode,
            "expected_exit": 1,
            "steps": summary["steps"] if summary else None,
            "usage": summary["usage"] if summary else None,
            "duration_ms": duration_ms,
            "live": True,
            "detail": (proc.stderr.strip().splitlines() or ["(no stderr)"])[-2:],
        }


def live_m1(env: dict[str, str]) -> dict:
    started = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="ruy-smoke-m1-") as tmp:
        tmp_path = Path(tmp)
        home_path = tmp_path / "home"
        workdir = copy_fixture(tmp_path)
        run_env = env.copy()
        run_env["RUY_HOME"] = str(home_path)

        input1 = (
            "Remember the code word MANGO. Reply with just OK.\n"
            "What code word did I ask you to remember? Reply with just the word.\n"
            "Which file and function decides whether a batch fits within the allowed capacity? Cite file and line.\n"
            "/quit\n"
        )
        print("--- live M1: streaming REPL, 3 prompts ---")
        try:
            proc1 = run_process([], workdir, run_env, input_text=input1, timeout=180)
        except subprocess.TimeoutExpired:
            return {"task_id": "live-repl-streaming-context", "passed": False, "reason": "process 1 timed out after 180s", "wall_clock_ms": round((time.monotonic() - started) * 1000)}
        print_agent_output(proc1.stderr, proc1.stdout)
        summaries1 = parse_all_summaries(proc1.stderr)

        input2 = "Repeat that code word once more. Reply with just the word.\n/quit\n"
        print("--- live M1: --continue, 1 prompt ---")
        try:
            proc2 = run_process(["--continue"], workdir, run_env, input_text=input2, timeout=180)
        except subprocess.TimeoutExpired:
            return {"task_id": "live-repl-streaming-context", "passed": False, "reason": "process 2 timed out after 180s", "wall_clock_ms": round((time.monotonic() - started) * 1000)}
        print_agent_output(proc2.stderr, proc2.stdout)
        summaries2 = parse_all_summaries(proc2.stderr)
        summaries = summaries1 + summaries2

        problems = []
        if proc1.returncode != 0:
            problems.append(f"proc1 exit={proc1.returncode}")
        if "MANGO" not in proc1.stdout:
            problems.append("second turn did not recall MANGO")
        if "validate_batch" not in proc1.stdout or "src/lib.rs" not in proc1.stdout:
            problems.append("diagnosis answer missing evidence")
        if not any(tool in proc1.stderr for tool in ("read_file", "grep", "glob", "search")):
            problems.append("no tool trace in streaming run")
        if len(summaries1) < 3 or any(s["ttft_ms"] is None for s in summaries1):
            problems.append("missing streaming summaries/ttft")
        if proc2.returncode != 0:
            problems.append(f"proc2 exit={proc2.returncode}")
        if "[resumed session " not in proc2.stderr:
            problems.append("continue did not resume session")
        if "MANGO" not in proc2.stdout.upper():
            problems.append("continue did not recall MANGO")
        if not summaries2 or summaries2[-1]["ttft_ms"] is None:
            problems.append("continued streaming summary/ttft missing")

        files = session_files(home_path)
        session_id = None
        message_count = None
        if len(files) != 1:
            problems.append(f"session files={len(files)}")
        else:
            path = files[0]
            if file_mode(path) != 0o600:
                problems.append("session mode not 0600")
            lines = read_jsonl(path)
            session_id = lines[0].get("id")
            messages = [e.get("message") for e in lines[1:] if e.get("kind") == "message"]
            message_count = len(messages)
            roles = [m.get("role") for m in messages]
            if len(messages) < 10 or roles.count("user") < 4 or roles.count("tool") < 1:
                problems.append(f"unexpected session messages: {len(messages)} roles={roles}")
        steps = sum(s["steps"] for s in summaries)
        total_tokens = sum(s["usage"]["total_tokens"] for s in summaries if s["usage"]) if summaries else 0
        costs = [s["cost_usd"] for s in summaries]
        cost = sum(costs) if costs and all(c is not None for c in costs) else "unknown"
        passed = not problems
        return {
            "task_id": "live-repl-streaming-context",
            "passed": passed,
            "reason": (
                "streaming REPL, multi-turn memory, streamed tool call on fixture, 0600 session JSONL and --continue recall all passed"
                if passed
                else "; ".join(problems)
            ),
            "steps": steps,
            "total_tokens": total_tokens,
            "wall_clock_ms": round((time.monotonic() - started) * 1000),
            "cost_usd": cost,
            "session_id": session_id,
            "message_entries": message_count,
            "summaries": summaries,
        }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main() -> int:
    print("Building ruy ...")
    build = subprocess.run(["cargo", "build", "--quiet"], cwd=str(ROOT))
    if build.returncode != 0:
        print("FAIL cargo build")
        return 1

    check_functions = [
        check_help,
        check_unknown_option,
        check_http_401_stub,
        check_unreachable,
        check_streaming_replay,
        check_streaming_tool_call,
        check_stream_truncated,
        check_stream_idle,
        check_retry_429,
        check_retry_5xx,
        check_retry_network,
        check_no_retry_403,
        check_final_step_no_tools,
        check_step_cap_one_stub,
        check_tool_matrix,
        check_bash_jobs,
        check_tui_diff_approval,
        check_repl_diff_review,
        check_context_and_settings,
        check_sessions,
        check_session_repair,
        check_cancel_sigint,
    ]
    checks = []
    for function in check_functions:
        check = function()
        checks.append(check)
        print(f"{'PASS' if check['passed'] else 'FAIL'} {check['name']}: {check['detail']}")

    live_enabled = os.environ.get("RUY_SMOKE_LIVE") == "1"
    live_record = None
    live_m1_record = None
    if not live_enabled:
        print(
            "SKIP live checks: set RUY_SMOKE_LIVE=1 and OPENCODE_API_KEY "
            "(M0 diagnosis + step cap, and M1 streaming REPL/--continue; costs a few thousand tokens)"
        )
    else:
        env = os.environ.copy()
        if not env.get("OPENCODE_API_KEY", "").strip():
            print("FAIL live: OPENCODE_API_KEY is not set")
            checks.append(check_dict("live-api-key", False, "OPENCODE_API_KEY is not set", live=True))
        else:
            print("Running live M0 diagnosis task ...")
            live_record = live_diagnosis(env)
            print(f"{'PASS' if live_record['passed'] else 'FAIL'} live-diagnosis: {live_record['reason']}")
            print("Running live M0 step-cap check ...")
            step_cap = live_step_cap(env)
            checks.append(step_cap)
            print(
                f"{'PASS' if step_cap['passed'] else 'FAIL'} live-step-cap: "
                f"exit={step_cap['exit_code']} duration_ms={step_cap['duration_ms']}"
            )
            print("Running live M1 streaming REPL + --continue check ...")
            live_m1_record = live_m1(env)
            print(f"{'PASS' if live_m1_record['passed'] else 'FAIL'} live-m1: {live_m1_record['reason']}")

    all_passed = (
        all(check["passed"] for check in checks)
        and (live_record is None or live_record["passed"])
        and (live_m1_record is None or live_m1_record["passed"])
    )
    result = {
        "suite": "m0-m1-smoke",
        "run_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "overall_passed": all_passed,
        "live_enabled": live_enabled,
        "checks": checks,
        "live_record": live_record,
        "live_m1_record": live_m1_record,
    }
    RESULT_PATH.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n")
    print(f"wrote {RESULT_PATH.relative_to(ROOT)}")
    print("SMOKE " + ("PASSED" if all_passed else "FAILED"))
    return 0 if all_passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
