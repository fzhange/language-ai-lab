"""Apply Supabase ownership to Mentor threads in the native Agent Server API."""

import os
from uuid import UUID

import httpx
from langgraph_sdk import Auth

from core.tracing import ENGLISH_MENTOR, HIGHLIGHT_BUDDY, TRANSLATOR

auth = Auth()
_LEGACY_USER = "legacy-client"
_SCOPE = "conversation_scope"
_OWNER = "mentor_owner"
_SAVED = "mentor"
_LEGACY = "legacy"
_LEGACY_THREADS = {"$or": [
    {_SCOPE: _LEGACY},
    # Threads created by older clients before conversation_scope was added.
    {"graph_id": HIGHLIGHT_BUDDY},
    {"graph_id": TRANSLATOR},
    {"graph_id": "translation-mentor"},
]}


@auth.authenticate
async def authenticate(headers: dict[bytes, bytes], authorization: str | None):
    # Existing desktop and extension clients can use their gateway credentials.
    if headers.get(b"x-mentor-auth") != b"supabase":
        return _LEGACY_USER

    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise Auth.exceptions.HTTPException(status_code=401, detail="Sign in to access Mentor history.")

    url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("SUPABASE_ANON_KEY")
    if not url or not key:
        raise Auth.exceptions.HTTPException(status_code=503, detail="Mentor history authentication is unavailable.")

    try:
        async with httpx.AsyncClient(timeout=5) as client:
            response = await client.get(
                f"{url}/auth/v1/user", headers={"apikey": key, "Authorization": f"Bearer {token}"},
            )
        if response.status_code in (401, 403):
            raise Auth.exceptions.HTTPException(status_code=401, detail="Sign in again to access Mentor history.")
        response.raise_for_status()
        return str(UUID(response.json()["id"]))
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        raise Auth.exceptions.HTTPException(
            status_code=503, detail="Mentor history authentication is unavailable.",
        ) from None


@auth.on.threads
async def authorize_thread(ctx: Auth.types.AuthContext, value: dict):
    identity = ctx.user.identity
    legacy = identity == _LEGACY_USER
    filters = _LEGACY_THREADS if legacy else {_SCOPE: _SAVED, _OWNER: identity}

    if ctx.action == "create":
        metadata = value.get("metadata")
        if metadata is None:  # The native copy endpoint supplies no new metadata.
            return legacy
        metadata.pop(_OWNER, None)
        if legacy:
            metadata[_SCOPE] = _LEGACY
        else:
            metadata.clear()
            metadata.update(filters, graph_id=ENGLISH_MENTOR)
    elif ctx.action == "update":
        if not legacy and value.get("action") not in {"interrupt", "rollback"}:
            return False
        if metadata := value.get("metadata"):
            metadata.pop(_OWNER, None)
            metadata.pop(_SCOPE, None)

    return filters


@auth.on.assistants
async def authorize_assistant(ctx: Auth.types.AuthContext, value: dict):
    if ctx.action in {"create", "update"} and (metadata := value.get("metadata")):
        metadata.pop(_OWNER, None)
        metadata.pop(_SCOPE, None)
    return True


@auth.on.threads.create_run
async def authorize_run(ctx: Auth.types.AuthContext, value: Auth.types.RunsCreate):
    # Native authorization receives a resolved assistant UUID, even for graph IDs.
    from langgraph_api.graph import get_assistant_id

    is_mentor = str(value["assistant_id"]) == get_assistant_id(ENGLISH_MENTOR)
    identity = ctx.user.identity
    kwargs = value.get("kwargs") or {}
    run_input = kwargs.get("input")
    deleting_turn = isinstance(run_input, dict) and "delete_turn" in run_input
    config = kwargs.get("config") or {}
    metadata = value["metadata"]
    metadata.pop(_OWNER, None)
    if config_metadata := config.get("metadata"):
        config_metadata.pop(_OWNER, None)
        config_metadata.pop(_SCOPE, None)

    if identity == _LEGACY_USER:
        if is_mentor and (value.get("thread_id") is not None or deleting_turn):
            return False
        metadata[_SCOPE] = _LEGACY
        return _LEGACY_THREADS

    if not is_mentor or not value.get("thread_id") or value.get("if_not_exists") == "create":
        return False
    if not isinstance(run_input, dict) or set(run_input) not in ({"question"}, {"delete_turn"}) or kwargs.get("command"):
        return False
    if deleting_turn and value.get("multitask_strategy") != "reject":
        return False
    configurable = config.get("configurable", {})
    if configurable.get("checkpoint_id") or configurable.get("checkpoint_ns"):
        return False
    configurable["user_id"] = identity
    metadata.pop(_SCOPE, None)
    return {_SCOPE: _SAVED, _OWNER: identity}
