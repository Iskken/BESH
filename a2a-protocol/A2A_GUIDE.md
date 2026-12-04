# A2A Setup — How our agents talk to each other

We use the [A2A protocol](https://github.com/a2aproject/A2A) (Agent2Agent, spec v1.0) via the official Python SDK `a2a-sdk` (v1.4). Every agent is a small HTTP server that:

1. Publishes an **Agent Card** (its name, skills, URL) at `GET /.well-known/agent-card.json`
2. Accepts **JSON-RPC** calls (`SendMessage`, `GetTask`, …) at `POST /`

Any agent can call any other agent if it knows the other agent's base URL. That's all there is to it.

## Layout

Everything lives in `a2a-protocol/` in the monorepo. Run all commands below from inside it (`cd a2a-protocol`).

```
a2a_common/        shared helpers — you shouldn't need to touch these
  server.py        serve_agent(): wraps your async function as an A2A agent
  client.py        ask_agent():   send text to any agent, get text back
agents/
  echo_agent.py          minimal agent (template, port 9001)
  orchestrator_agent.py  agent that calls other agents (port 9000)
scripts/call_agent.py    CLI to test any agent
```

## Setup (once)

```bash
# install uv if needed: curl -LsSf https://astral.sh/uv/install.sh | sh
cd a2a-protocol
uv sync
```

## Quick test

```bash
uv run python -m agents.echo_agent           # terminal 1
uv run python -m agents.orchestrator_agent   # terminal 2

uv run python -m scripts.call_agent http://localhost:9001 --card   # view agent card
uv run python -m scripts.call_agent http://localhost:9000 "hello"  # orchestrator -> echo
```

## Make your own agent

Copy `agents/echo_agent.py` to `agents/<your_name>_agent.py`, **pick a unique port**, and put your logic in `handle`:

```python
from a2a_common import Skill, serve_agent

async def handle(text: str, ctx) -> str:
    # call your LLM / tools here; return the answer as text
    return f"result for: {text}"

if __name__ == "__main__":
    serve_agent(
        name="Research Agent",
        description="Finds and summarizes sources.",   # other agents read this!
        handler=handle,
        skills=[Skill(id="research", name="Research", description="Web research on a topic")],
        port=9002,
    )
```

- Raise an exception → the caller gets a `FAILED` task with the error text (not a crash).
- `ctx.context_id` identifies the conversation; `ctx.task_id` the current task.
- Write good `description` / skills — that's how an orchestrator LLM decides whom to call.

## Call another agent

```python
from a2a_common import ask_agent, get_agent_card

answer = await ask_agent("http://localhost:9002", "summarize X")

# keep a multi-turn conversation: reuse the context_id
answer = await ask_agent(url, "follow-up question", context_id=ctx.context_id)

card = await get_agent_card(url)   # card.name, card.description, card.skills
```

**Discovery tip:** pass peer URLs via env var (see `orchestrator_agent.py`, `AGENT_URLS=http://a:9001,http://b:9002`), fetch their cards at startup, and feed names/descriptions/skills to your LLM as tool options.

## Connecting across laptops

| Situation | What to do |
|---|---|
| Same machine | `http://localhost:<port>` |
| Same Wi-Fi | Use host's LAN IP (`ipconfig getifaddr en0` on macOS) and start with `PUBLIC_URL=http://192.168.x.x:9002/ uv run python -m agents.my_agent` |
| Different networks / demo | `ngrok http 9002`, then start with `PUBLIC_URL=https://xxxx.ngrok.app/` |

`PUBLIC_URL` is the URL written into the Agent Card — callers use it, so it must be reachable from *their* machine. Servers bind to `0.0.0.0`, so macOS may ask to allow incoming connections — click Allow.

**Port registry** (edit as we go):

| Port | Agent | Owner |
|---|---|---|
| 9000 | Orchestrator | |
| 9001 | Echo (example) | |
| 9002 | | |
| 9003 | | |

## Raw HTTP (for non-Python agents / debugging)

```bash
curl localhost:9001/.well-known/agent-card.json

curl -s localhost:9001/ -H 'Content-Type: application/json' -H 'A2A-Version: 1.0' -d '{
  "jsonrpc":"2.0","id":1,"method":"SendMessage",
  "params":{"message":{"role":"ROLE_USER","messageId":"m1","parts":[{"text":"hi"}]}}}'
```

The reply is a Task: read `result.task.status.state` (`TASK_STATE_COMPLETED` / `TASK_STATE_FAILED`) and the answer in `result.task.artifacts[0].parts[0].text`. Our servers also accept the older v0.3 format (`"method":"message/send"`), so agents built with older SDKs or other languages (JS/Java/Go SDKs in the A2A repo) can still connect.

## Gotchas

- **Port already in use** → another agent is on it; pick another and update the table.
- **Timeouts** — the client waits up to 300 s (`a2a_common/client.py`). Slow LLM chains may need more.
- **State is in memory** — tasks are lost on restart. Fine for a hackathon.
- **No auth** — don't expose secrets through agents tunneled via ngrok.
- The SDK uses protobuf types (`a2a.types.a2a_pb2`), not pydantic. Older tutorials showing `from a2a.types import AgentCard` / `A2AStarletteApplication` are for v0.3 and won't work as-is.

## Links

- Spec: https://a2a-protocol.org/latest/specification/
- Python SDK: https://github.com/a2aproject/a2a-python
- Samples: https://github.com/a2aproject/a2a-samples
