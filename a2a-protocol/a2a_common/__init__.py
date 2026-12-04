"""Thin helpers over a2a-sdk so each agent is ~20 lines.

Server side:  serve_agent(...)   -> exposes an async handler as an A2A agent
Client side:  ask_agent(...)     -> sends text to any A2A agent, returns text
"""

from a2a_common.client import ask_agent, get_agent_card
from a2a_common.server import Skill, build_app, serve_agent

__all__ = ["Skill", "ask_agent", "build_app", "get_agent_card", "serve_agent"]
