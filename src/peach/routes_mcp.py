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

from . import __version__, web_xunlei
from .downloads import DownloadError
from .routes_auth import require_auth
from .user_messages import UserFacingError

router = APIRouter()

PROTOCOL_VERSION = "2024-11-05"

MCP_TOOLS: tuple[dict[str, Any], ...] = (
    {
        "name": "xunlei_status",
        "description": "获取威联通 NAS 迅雷代理连接状态、设备名、实时速率、磁盘剩余空间及队列汇总。",
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_list_tasks",
        "description": "查询 NAS 迅雷下载任务列表，附带 Peach 媒体库实时联动状态（ingested/ready_to_ingest/upgrade/duplicate/untracked）。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "enum": ["all", "running", "completed", "paused", "error"],
                    "description": "按任务状态筛选，默认 all。",
                },
                "query": {
                    "type": "string",
                    "description": "按任务名、番号或路径关键字筛选。",
                },
                "only_untracked": {
                    "type": "boolean",
                    "description": "为 true 时仅返回尚未入库 Peach 的任务。",
                },
                "limit": {
                    "type": "integer",
                    "description": "最多返回条数（1-200，默认 50）。",
                },
            },
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_resolve_links",
        "description": "解析 magnet/ed2k/HTTP 链接（支持单空格或换行分隔），过滤小于阈值的文件与种子内广告小文件，并与 Peach 媒体库查重及识别洗版升级。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "urls": {
                    "oneOf": [
                        {"type": "string"},
                        {"type": "array", "items": {"type": "string"}},
                    ],
                    "description": "一条或多条下载链接（字符串支持单空格或换行分隔）。",
                },
                "filter_small_files": {
                    "type": "boolean",
                    "description": "是否过滤小于阈值的文件与种子内小文件，默认 true。",
                },
                "min_file_size_mb": {
                    "type": "integer",
                    "description": "最小文件体积阈值（MB），默认 500。",
                },
            },
            "required": ["urls"],
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_add_downloads",
        "description": "自动解析、按体积过滤（默认 >=500 MB 含种子子文件 sub_file_index）并查重后，批量提交下载任务到威联通 NAS 迅雷。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "urls": {
                    "oneOf": [
                        {"type": "string"},
                        {"type": "array", "items": {"type": "string"}},
                    ],
                    "description": "一条或多条 magnet/ed2k/HTTP 链接（支持单空格或换行分隔）。",
                },
                "filter_small_files": {
                    "type": "boolean",
                    "description": "默认 true，自动剔除小体积链接与种子内小文件。",
                },
                "min_file_size_mb": {
                    "type": "integer",
                    "description": "最小文件体积阈值（MB），默认 500。",
                },
                "skip_existing": {
                    "type": "boolean",
                    "description": "默认 true，跳过 Peach 或迅雷队列已有同规格资源（检测到洗版升级仍默认保留）。",
                },
                "allow_upgrades": {
                    "type": "boolean",
                    "description": "默认 true，对 4K / LTX / 无码破解等更高规格资源放行洗版下载。",
                },
                "target_dir": {
                    "type": "string",
                    "description": "可选 NAS 保存目录，留空使用已配置的默认下载目录。",
                },
            },
            "required": ["urls"],
            "additionalProperties": False,
        },
    },
    {
        "name": "xunlei_batch_action",
        "description": "对 NAS 迅雷任务执行批量操作：pause（暂停）、resume（继续）、delete（删除记录，默认不删盘上文件）、ingest（触发 Peach 入库）或 clear_ingested（清理全部已入库任务记录）。",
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
                    "description": "任务 ID 列表（clear_ingested 时可省略）。",
                },
                "delete_files": {
                    "type": "boolean",
                    "description": "仅 delete 生效，是否连同 NAS 磁盘文件一起删除，默认 false。",
                },
            },
            "required": ["action"],
            "additionalProperties": False,
        },
    },
    {
        "name": "peach_search_library",
        "description": "检索 Peach 本地媒体库，按番号、标题、艺人、厂牌或路径查询已入库影片的分辨率、路径与观看记录。",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": "检索词（番号如 SSIS-743、艺人名、厂牌名或片名片段）；留空返回最近入库。",
                },
                "limit": {
                    "type": "integer",
                    "description": "最多返回条数（1-100，默认 20）。",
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
            "instructions": "Peach 本地媒体库与威联通 NAS 迅雷下载管理 MCP 服务。",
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
