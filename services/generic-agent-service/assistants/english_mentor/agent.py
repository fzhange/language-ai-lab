"""Stateless mentor graph; reads local language notes to ground explanations."""

import json
from pathlib import Path

from langchain_core.messages import AnyMessage, SystemMessage
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition
from pydantic import BaseModel, Field, field_validator

from assistants.english_mentor.knowledge import read_knowledge, search_knowledge
from core.model import get_chat_model
from core.tracing import ENGLISH_MENTOR, with_trace_tags

_PROMPT = (Path(__file__).parent / "prompts" / "instructions.md").read_text(encoding="utf-8")

# The mentor only uses local, read-only knowledge readers. The interactive MCP
# teaching app was removed, so tools are loaded eagerly with no external service
# to discover at runtime.
TOOLS = [search_knowledge, read_knowledge]


class MentorInput(BaseModel):
    messages: list[AnyMessage] = Field(min_length=1, max_length=180)

    @field_validator("messages")
    @classmethod
    def validate_messages(cls, messages):
        if any(message.type not in {"human", "ai", "tool"} for message in messages):
            raise ValueError("Only learner, mentor, and tool-result history is accepted.")
        if messages[-1].type != "human" or not str(messages[-1].content).strip():
            raise ValueError("The conversation must end with a learner question.")
        if len(str(messages[-1].content)) > 4000:
            raise ValueError("The learner question is too long.")
        if len(json.dumps([message.model_dump() for message in messages], ensure_ascii=False)) > 120_000:
            raise ValueError("Conversation history is too large.")
        return messages


def make_english_mentor():
    async def respond(state: MessagesState):
        model = get_chat_model().bind_tools(TOOLS)
        answer = await model.ainvoke([SystemMessage(content=_PROMPT), *state["messages"]])
        return {"messages": [answer]}

    async def run_tools(state: MessagesState):
        return await ToolNode(TOOLS).ainvoke(state)

    def validate(state: MessagesState):
        # StateGraph input_schema describes the API; explicitly validate before
        # any model or tool execution, including direct graph invocations.
        MentorInput.model_validate(state)
        return {}

    builder = StateGraph(MessagesState, input_schema=MentorInput)
    builder.add_node("validate", validate)
    builder.add_node("mentor", respond)
    builder.add_node("tools", run_tools)
    builder.add_edge(START, "validate")
    builder.add_edge("validate", "mentor")
    builder.add_conditional_edges("mentor", tools_condition, {"tools": "tools", END: END})
    builder.add_edge("tools", "mentor")
    return with_trace_tags(builder.compile(checkpointer=False, name=ENGLISH_MENTOR), ENGLISH_MENTOR)
