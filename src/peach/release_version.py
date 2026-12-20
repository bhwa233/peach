"""旧三段版本与独立发行的北京时间日期版本。"""
from datetime import date
import re


def parse(value: object) -> tuple[int, ...] | None:
    if not isinstance(value, str):
        return None
    if re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", value):
        return tuple(map(int, value.split(".")))
    if not re.fullmatch(r"[0-9]{4}\.[1-9][0-9]?\.[1-9][0-9]?\.[1-9][0-9]*", value):
        return None
    year, month, day, serial = map(int, value.split("."))
    try:
        date(year, month, day)
    except ValueError:
        return None
    return year, month, day, serial


def calendar_tag(tag: str) -> tuple[int, ...] | None:
    if tag.startswith("v"):
        key = parse(tag[1:])
        if key and len(key) == 4:
            return key
    return None
