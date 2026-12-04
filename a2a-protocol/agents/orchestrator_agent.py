"""Example of an agent that calls other agents over A2A.

Run:  uv run python -m agents.orchestrator_agent   (port 9000)
Peers come from AGENT_URLS (comma-separated), default: the echo agent.
"""

import asyncio
import os

from a2a_common import Skill, ask_agent, serve_agent

PEERS = os.environ.get("AGENT_URLS", "http://localhost:9001").split(",")


async def handle(text: str, ctx) -> str:
    # Fan out to every peer in parallel, keep the same conversation context
    replies = await asyncio.gather(
        *(ask_agent(url, text, context_id=ctx.context_id) for url in PEERS),
        return_exceptions=True,
    )
    return "\n".join(f"{url} -> {r}" for url, r in zip(PEERS, replies))


if __name__ == "__main__":
    serve_agent(
        name="Orchestrator",
        description="Forwards the request to peer agents and merges their answers.",
        handler=handle,
        skills=[Skill(id="fanout", name="Fan-out", description="Ask all peer agents")],
        port=9000,
    )
