"""CLI to inspect / talk to any A2A agent.

  uv run python -m scripts.call_agent http://localhost:9001 "hello"
  uv run python -m scripts.call_agent http://localhost:9001 --card
"""

import asyncio
import sys

from google.protobuf.json_format import MessageToJson

from a2a_common import ask_agent, get_agent_card


async def main() -> None:
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    url, arg = sys.argv[1], sys.argv[2]
    if arg == "--card":
        print(MessageToJson(await get_agent_card(url)))
    else:
        print(await ask_agent(url, " ".join(sys.argv[2:])))


if __name__ == "__main__":
    asyncio.run(main())
