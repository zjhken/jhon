import json
from pathlib import Path

import pytest

from jhon import JhonParseError, parse, serialize, serialize_pretty

CASES = json.loads((Path(__file__).resolve().parents[1] / "tests/parse.json").read_text(encoding="utf-8"))
assert CASES


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["id"])
def test_shared_parse_corpus(case):
    if case.get("error"):
        with pytest.raises(JhonParseError):
            parse(case["input"])
    else:
        value = parse(case["input"])
        assert value == case["value"]
        if "compact" in case:
            assert serialize(value) == case["compact"]
        if "pretty" in case:
            assert serialize_pretty(value) == case["pretty"]
