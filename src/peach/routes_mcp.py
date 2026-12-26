"""Peach × 迅雷 MCP Streamable HTTP 端点（`POST /mcp`）。

基于标准 JSON-RPC 2.0（MCP 2024-11-05 / 2025-03-26）零外部依赖实现，复用 Peach
现有 `require_auth` 鉴权（本机或携带 Bearer API Token），让 Antigravity / Claude /
Cursor 等智能体直接查询 Peach 媒体库、解析过滤磁力/ed2k 并管理威联通 NAS 迅雷任务。
"""
from __future__ import annotations

import json
from typing import Any, Mapping

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from . import __version__, interface_text, web_xunlei
from .downloads import DownloadError
from .routes_auth import require_auth
from .user_messages import UserFacingError

router = APIRouter()

PROTOCOL_VERSION = "2024-11-05"

MCP_TOOLS: tuple[dict[str, Any], ...] = (
    {
        "name": "xunlei_status",
        "description": interface_text.text("server:mcp.status"),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_list_tasks",
        "description": interface_text.text("server:mcp.tasks"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "enum": ["all", "running", "completed", "paused", "error"],
                    "description": interface_text.text("server:mcp.state"),
                },
                "query": {
                    "type": "string",
                    "description": interface_text.text("server:mcp.keyword"),
                },
                "only_untracked": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.pending"),
                },
                "limit": {
                    "type": "integer",
                    "description": interface_text.text("server:mcp.taskLimit"),
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_resolve_links",
        "description": interface_text.text("server:mcp.resolve"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "urls": {
                    "oneOf": [
                        {"type": "string"},
                        {"type": "array", "items": {"type": "string"}},
                    ],
                    "description": interface_text.text("server:mcp.links"),
                },
                "filter_small_files": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.filter"),
                },
                "min_file_size_mb": {
                    "type": "integer",
                    "description": interface_text.text("server:mcp.minSize"),
                },
            },
            "required": ["urls"],
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_add_downloads",
        "description": interface_text.text("server:mcp.submit"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "urls": {
                    "oneOf": [
                        {"type": "string"},
                        {"type": "array", "items": {"type": "string"}},
                    ],
                    "description": interface_text.text("server:mcp.submitLinks"),
                },
                "filter_small_files": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.filterSubfiles"),
                },
                "min_file_size_mb": {
                    "type": "integer",
                    "description": interface_text.text("server:mcp.submitSize"),
                },
                "skip_existing": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.skipExisting"),
                },
                "allow_upgrades": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.allowUpgrade"),
                },
                "target_dir": {
                    "type": "string",
                    "description": interface_text.text("server:mcp.directory"),
                },
            },
            "required": ["urls"],
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_batch_action",
        "description": interface_text.text("server:mcp.actions"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": ["pause", "resume", "delete", "ingest", "clear_ingested"],
                },
                "task_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": interface_text.text("server:mcp.taskIds"),
                },
                "delete_files": {
                    "type": "boolean",
                    "description": interface_text.text("server:mcp.deleteFiles"),
                },
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "peach_search_library",
        "description": interface_text.text("server:mcp.search"),
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": interface_text.text("server:mcp.query"),
                },
                "limit": {
                    "type": "integer",
                    "description": interface_text.text("server:mcp.searchLimit"),
                },
            },
            "additionalProperties": False,
        },
    },
)


def _rpc_ok(req_id: Any, result: dict[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "result": result}


def _rpc_err(req_id: Any, code: int, message: str) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}}


def _tool_result(payload: Any, *, is_error: bool = False) -> dict[str, Any]:
    return {
        "content": [{"type": "text", "text": json.dumps(payload, ensure_ascii=False, indent=2)}],
        "structuredContent": payload if isinstance(payload, dict) else {"data": payload},
        "isError": is_error,
    }


def _call_xunlei_list_tasks(contract, args: Mapping[str, Any]) -> dict[str, Any]:
    snap = web_xunlei.q_xunlei_tasks(contract, {})
    status_filter = str(args.get("status") or "all").strip().lower()
    query = str(args.get("query") or "").strip().lower()
    only_untracked = bool(args.get("only_untracked", False))
    limit = max(1, min(int(args.get("limit") or 50), 200))

    filtered = []
    for task in snap.get("tasks", []):
        st = task.get("status")
        if status_filter == "running" and st not in ("running", "pending"):
            continue
        if status_filter in ("completed", "paused", "error") and st != status_filter:
            continue
        if only_untracked and task.get("peach_status") == "ingested":
            continue
        if query:
            hay = f"{task.get('name','')} {task.get('code','')} {task.get('local_path','')} {task.get('performer','')}".lower()
            if query not in hay:
                continue
        filtered.append(task)
    return {
        "configured": snap["configured"],
        "connected": snap["connected"],
        "error": snap["error"],
        "summary": snap["summary"],
        "matched": len(filtered),
        "tasks": filtered[:limit],
    }


def _call_xunlei_add(contract, args: Mapping[str, Any]) -> dict[str, Any]:
    resolved = web_xunlei.w_xunlei_resolve(
        contract,
        {
            "urls": args.get("urls"),
            "filter_small_files": args.get("filter_small_files", True),
            "min_file_size_mb": args.get("min_file_size_mb", 500),
        },
    )
    skip_existing = bool(args.get("skip_existing", True))
    allow_upgrades = bool(args.get("allow_upgrades", True))

    chosen = []
    skipped = []
    for item in resolved["items"]:
        st = item["dedup_status"]
        if st == "ready":
            chosen.append(item)
        elif st == "upgrade" and allow_upgrades:
            chosen.append(item)
        elif not skip_existing and st in ("in_peach", "in_xunlei") and item.get("ok"):
            chosen.append(item)
        else:
            skipped.append({
                "url": item["url"],
                "name": item.get("name", ""),
                "reason": st,
                "error": item.get("error", ""),
            })

    if not chosen:
        return {"ok": True, "submitted": 0, "skipped": skipped, "tasks": [], "errors": []}

    submit_payload = [
        {
            "url": it["url"],
            "name": it["name"],
            "file_name": it["file_name"],
            "file_size": it.get("effective_size", it.get("file_size", 0)),
            "file_count": it.get("kept_file_count", it.get("file_count", 1)),
            "sub_file_index": it.get("sub_file_index", ""),
        }
        for it in chosen
    ]
    created = web_xunlei.w_xunlei_create(
        contract,
        {"items": submit_payload, "target_dir": args.get("target_dir") or ""},
    )
    return {**created, "skipped": skipped}


def dispatch_mcp_tool(contract, name: str, arguments: Mapping[str, Any]) -> dict[str, Any]:
    try:
        if name == "xunlei_status":
            snap = web_xunlei.q_xunlei_tasks(contract, {})
            return _tool_result({
                "configured": snap["configured"],
                "connected": snap["connected"],
                "error": snap["error"],
                "summary": snap["summary"],
            })
        if name == "xunlei_list_tasks":
            return _tool_result(_call_xunlei_list_tasks(contract, arguments))
        if name == "xunlei_resolve_links":
            return _tool_result(web_xunlei.w_xunlei_resolve(contract, arguments))
        if name == "xunlei_add_downloads":
            return _tool_result(_call_xunlei_add(contract, arguments))
        if name == "xunlei_batch_action":
            return _tool_result(web_xunlei.w_xunlei_batch(contract, arguments))
        if name == "peach_search_library":
            items = web_xunlei.search_peach_library(
                contract,
                str(arguments.get("query") or ""),
                limit=int(arguments.get("limit") or 20),
            )
            return _tool_result({"count": len(items), "items": items})
    except (DownloadError, UserFacingError, ValueError) as exc:
        return _tool_result({"error": str(getattr(exc, "detail", "") or exc)}, is_error=True)
    return _tool_result({"error": f"Unknown tool: {name}"}, is_error=True)


def handle_mcp_message(contract, payload: Any) -> dict[str, Any] | None:
    """处理单条 MCP JSON-RPC 2.0 消息；notification 返回 None。"""
    if not isinstance(payload, Mapping) or payload.get("jsonrpc") != "2.0":
        return _rpc_err(None, -32600, "Invalid JSON-RPC 2.0 request")
    method = str(payload.get("method") or "")
    req_id = payload.get("id")
    params = payload.get("params") if isinstance(payload.get("params"), Mapping) else {}

    if method == "notifications/initialized" or (req_id is None and method.startswith("notifications/")):
        return None
    if method == "initialize":
        return _rpc_ok(req_id, {
            "protocolVersion": PROTOCOL_VERSION,
            "capabilities": {"tools": {"listChanged": False}},
            "serverInfo": {"name": "peach-mcp", "version": __version__},
            "instructions": interface_text.text("server:mcp.instructions"),
        })
    if method == "ping":
        return _rpc_ok(req_id, {})
    if method == "tools/list":
        return _rpc_ok(req_id, {"tools": list(MCP_TOOLS)})
    if method == "tools/call":
        tool_name = str(params.get("name") or "")
        arguments = params.get("arguments") if isinstance(params.get("arguments"), Mapping) else {}
        if not tool_name:
            return _rpc_err(req_id, -32602, "Missing tool name")
        return _rpc_ok(req_id, dispatch_mcp_tool(contract, tool_name, arguments))
    return _rpc_err(req_id, -32601, f"Method not found: {method}")


@router.post("/mcp")
async def mcp_endpoint(request: Request, _args=Depends(require_auth)):
    try:
        payload = await request.json()
    except Exception:
        return JSONResponse(_rpc_err(None, -32700, "Parse error"), status_code=400)
    response = handle_mcp_message(request.app.state.web_contract, payload)
    if response is None:
        return JSONResponse({}, status_code=202)
    return JSONResponse(response, status_code=200)
