"""Call any A2A agent by base URL."""

import httpx
from a2a.client import A2ACardResolver, ClientConfig, create_client
from a2a.helpers import get_stream_response_text, new_text_message
from a2a.types.a2a_pb2 import AgentCard, Role, SendMessageRequest

TIMEOUT = httpx.Timeout(300.0)  # LLM agents can be slow


async def get_agent_card(url: str) -> AgentCard:
    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
        return await A2ACardResolver(http, url).get_agent_card()


async def ask_agent(url: str, text: str, context_id: str | None = None) -> str:
    """Send `text` to the agent at `url` and return its final text reply.

    Pass the same `context_id` across calls to keep one conversation thread.
    """
    async with httpx.AsyncClient(timeout=TIMEOUT) as http:
        client = await create_client(
            url, client_config=ClientConfig(streaming=False, httpx_client=http)
        )
        message = new_text_message(text, context_id=context_id, role=Role.ROLE_USER)
        reply = ""
        async for response in client.send_message(SendMessageRequest(message=message)):
            reply = get_stream_response_text(response) or reply
        return reply
