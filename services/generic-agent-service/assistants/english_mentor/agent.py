"""Mentor graph with a persistent transcript and a bounded model context."""

import json
from itertools import pairwise
from pathlib import Path
from typing import Annotated, Literal, NotRequired, TypedDict
from uuid import UUID

from langchain_core.messages import AnyMessage, HumanMessage, RemoveMessage, SystemMessage
from langgraph.channels import EphemeralValue
from langgraph.graph import END, START, MessagesState, StateGraph
from langgraph.prebuilt import ToolNode, tools_condition
from langgraph.types import Command
from pydantic import BaseModel, Field, StringConstraints, field_validator

from assistants.english_mentor.knowledge import read_knowledge, search_knowledge
from core.model import get_chat_model
from core.tracing import ENGLISH_MENTOR, with_trace_tags

_PROMPT = (Path(__file__).parent / "prompts" / "instructions.md").read_text(encoding="utf-8")

# The mentor only uses local, read-only knowledge readers. The interactive MCP
# teaching app was removed, so tools are loaded eagerly with no external service
# to discover at runtime.
TOOLS = [search_knowledge, read_knowledge]


class GuestInput(BaseModel):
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


class MentorQuestion(BaseModel):
    id: UUID
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class MentorInput(TypedDict, total=False):
    messages: list[AnyMessage]
    question: Annotated[dict, EphemeralValue(dict)]
    delete_turn: Annotated[str, EphemeralValue(str)]


class MentorState(MessagesState):
    question: NotRequired[Annotated[dict, EphemeralValue(dict)]]
    delete_turn: NotRequired[Annotated[str, EphemeralValue(str)]]


def answered(messages: list[AnyMessage]) -> bool:
    return bool(messages and messages[-1].type == "ai" and not messages[-1].tool_calls
                and messages[-1].content)


def turn_end(messages: list[AnyMessage], start: int) -> int:
    return next(
        (index for index in range(start + 1, len(messages)) if messages[index].type == "human"),
        len(messages),
    )


def model_context(messages: list[AnyMessage]) -> list[AnyMessage]:
    starts = [i for i, message in enumerate(messages) if message.type == "human"]
    # Previous turns stay together with their tool results. Skip incomplete
    # turns, but keep tool calls in the current turn as the graph resolves them.
    context = messages[starts[-1]:]
    size = sum(len(message.model_dump_json()) for message in context)
    for start, end in reversed(list(pairwise(starts[-11:]))):
        turn = messages[start:end]
        if not answered(turn):
            continue
        size += sum(len(message.model_dump_json()) for message in turn)
        if size > 100_000 or len(turn) + len(context) > 180:
            break
        context = turn + context
    return context


def make_english_mentor():
    async def respond(state: MessagesState):
        model = get_chat_model().bind_tools(TOOLS)
        answer = await model.ainvoke([SystemMessage(content=_PROMPT), *model_context(state["messages"])])
        return {"messages": [answer]}

    async def run_tools(state: MessagesState):
        return await ToolNode(TOOLS).ainvoke(state)

    def prepare(state: MentorState) -> Command[Literal["mentor", "__end__"]]:
        messages = state.get("messages", [])
        if "delete_turn" in state:
            question_id = str(UUID(state["delete_turn"]))
            start = next(
                (i for i, item in enumerate(messages) if item.type == "human" and item.id == question_id),
                None,
            )
            turn = messages[start:turn_end(messages, start)] if start is not None else []
            return Command(goto=END, update={"messages": [RemoveMessage(id=item.id) for item in turn]})

        if "question" not in state:
            GuestInput.model_validate(state)
            return Command(goto="mentor")

        question = MentorQuestion.model_validate(state["question"])
        question_id = str(question.id)
        for index, message in enumerate(messages):
            if message.id != question_id:
                continue
            if message.type != "human" or message.content != question.content:
                raise ValueError("Question IDs must identify the same learner question.")
            end = turn_end(messages, index)
            if answered(messages[index + 1:end]):
                return Command(goto=END, update={"messages": [messages[end - 1]]})
            if end != len(messages):
                raise ValueError("This question was followed by a newer turn.")
            return Command(goto="mentor", update={"messages": [RemoveMessage(id=item.id) for item in messages[index + 1:]]})

        return Command(goto="mentor", update={"messages": [HumanMessage(id=question_id, content=question.content)]})

    builder = StateGraph(MentorState, input_schema=MentorInput, output_schema=MessagesState)
    builder.add_node("prepare", prepare)
    builder.add_node("mentor", respond)
    builder.add_node("tools", run_tools)
    builder.add_edge(START, "prepare")
    builder.add_conditional_edges("mentor", tools_condition, {"tools": "tools", END: END})
    builder.add_edge("tools", "mentor")
    return with_trace_tags(builder.compile(name=ENGLISH_MENTOR), ENGLISH_MENTOR)
