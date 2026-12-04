"""Minimal A2A agent. Copy this file to start your own.

Run:  uv run python -m agents.echo_agent      (port 9001)
"""

from a2a_common import Skill, serve_agent


async def handle(text: str, ctx) -> str:
    # Replace with your real logic (LLM call, tools, etc.)
    return f"echo: {text}"


if __name__ == "__main__":
    serve_agent(
        name="Echo Agent",
        description="Repeats back whatever it receives.",
        handler=handle,
        skills=[Skill(id="echo", name="Echo", description="Echoes input", examples=["hello"])],
        port=9001,
    )
