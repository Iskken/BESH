"""Turn an async `handler(text, ctx) -> str` into a running A2A server."""

import os
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

import uvicorn
from a2a.helpers import new_task_from_user_message, new_text_message, new_text_part
from a2a.server.agent_execution import AgentExecutor, RequestContext
from a2a.server.events import EventQueue
from a2a.server.request_handlers import DefaultRequestHandler
from a2a.server.routes import create_agent_card_routes, create_jsonrpc_routes
from a2a.server.tasks import InMemoryTaskStore, TaskUpdater
from a2a.types.a2a_pb2 import (
    AgentCapabilities,
    AgentCard,
    AgentInterface,
    AgentSkill,
)
from a2a.utils.constants import PROTOCOL_VERSION_CURRENT, TransportProtocol
from starlette.applications import Starlette

# handler(user_text, request_context) -> reply text
Handler = Callable[[str, RequestContext], Awaitable[str]]


@dataclass
class Skill:
    id: str
    name: str
    description: str
    tags: list[str] = field(default_factory=list)
    examples: list[str] = field(default_factory=list)


class _HandlerExecutor(AgentExecutor):
    """Runs the handler as an A2A Task: working -> artifact -> completed/failed."""

    def __init__(self, handler: Handler):
        self.handler = handler

    async def execute(self, context: RequestContext, event_queue: EventQueue) -> None:
        task = context.current_task or new_task_from_user_message(context.message)
        if not context.current_task:
            await event_queue.enqueue_event(task)
        updater = TaskUpdater(event_queue, task.id, task.context_id)
        await updater.start_work()
        try:
            reply = await self.handler(context.get_user_input(), context)
        except Exception as e:  # surface errors to the caller instead of a 500
            await updater.failed(
                new_text_message(f"Error: {e}", context_id=task.context_id, task_id=task.id)
            )
            return
        await updater.add_artifact([new_text_part(reply)], name="result")
        await updater.complete()

    async def cancel(self, context: RequestContext, event_queue: EventQueue) -> None:
        await TaskUpdater(event_queue, context.task_id, context.context_id).cancel()


def build_app(
    name: str,
    description: str,
    handler: Handler,
    skills: list[Skill],
    public_url: str,
) -> Starlette:
    card = AgentCard(
        name=name,
        description=description,
        version="0.1.0",
        supported_interfaces=[
            AgentInterface(
                url=public_url,
                protocol_binding=TransportProtocol.JSONRPC.value,
                protocol_version=PROTOCOL_VERSION_CURRENT,
            )
        ],
        capabilities=AgentCapabilities(streaming=True),
        default_input_modes=["text/plain"],
        default_output_modes=["text/plain"],
        skills=[
            AgentSkill(
                id=s.id,
                name=s.name,
                description=s.description,
                tags=s.tags or [s.id],  # spec requires at least one tag
                examples=s.examples,
            )
            for s in skills
        ],
    )
    request_handler = DefaultRequestHandler(
        agent_executor=_HandlerExecutor(handler),
        task_store=InMemoryTaskStore(),
        agent_card=card,
    )
    routes = create_agent_card_routes(card) + create_jsonrpc_routes(
        request_handler, rpc_url="/", enable_v0_3_compat=True
    )
    return Starlette(routes=routes)


def serve_agent(
    name: str,
    description: str,
    handler: Handler,
    skills: list[Skill],
    port: int,
    host: str = "0.0.0.0",
) -> None:
    """Start the agent. Set PUBLIC_URL when teammates reach you via LAN IP / ngrok."""
    public_url = os.environ.get("PUBLIC_URL", f"http://localhost:{port}/")
    app = build_app(name, description, handler, skills, public_url)
    print(f"[{name}] card: {public_url.rstrip('/')}/.well-known/agent-card.json")
    uvicorn.run(app, host=host, port=port)
