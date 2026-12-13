"""Direct Markdown format validation ported from THA Codex 0.6.2 native/codex_report.py."""

import re


MAX_REPORT_BYTES = 262_144
SECTIONS = (
    "Basic Information", "Assessment", "Incident Summary", "Key Findings",
    "Technical Analysis", "Gap", "Recommended Actions",
)
VERDICTS = frozenset({"Benign", "True Positive", "False Positive", "Inconclusive"})
HEADING = re.compile(r"^ {0,3}##[ \t]+(.+?)\s*$")
FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")
VERDICT_ROW = re.compile(r"^\s*\|\s*Verdict\s*\|\s*([^|]+?)\s*\|\s*$")


class ReportFormatError(ValueError):
    pass


def inspect_markdown(markdown):
    if not isinstance(markdown, str) or not markdown.strip() or "\x00" in markdown:
        raise ReportFormatError("invalid_markdown")
    if len(markdown.encode("utf-8")) > MAX_REPORT_BYTES:
        raise ReportFormatError("report_too_large")
    headings, verdicts = [], []
    sections = {}
    fence = None
    for line in markdown.splitlines():
        mark = FENCE.match(line)
        if fence:
            if mark and mark[1][0] == fence[0] and len(mark[1]) >= len(fence) and not mark[2].strip():
                fence = None
            continue
        if mark:
            fence = mark[1]
            continue
        heading = HEADING.match(line)
        if heading:
            headings.append(heading[1])
            sections[heading[1]] = []
        elif headings and line.strip():
            sections[headings[-1]].append(line.strip())
            match = VERDICT_ROW.match(line)
            if match:
                verdicts.append((headings[-1], match[1]))
    if fence is not None or tuple(headings) != SECTIONS:
        raise ReportFormatError("invalid_section_order")
    if any(not sections[name] for name in SECTIONS):
        raise ReportFormatError("empty_report_section")
    if len(verdicts) != 1 or verdicts[0][0] != SECTIONS[0] or verdicts[0][1] not in VERDICTS:
        raise ReportFormatError("invalid_report_verdict")
    return {"verdict": verdicts[0][1], "assessment": " ".join(sections["Assessment"])[:6000]}


def report_format():
    return (
        "Use exactly these seven level-two headings in this order. A level-one title may precede them. "
        "Put one | Verdict | … | row in Basic Information. The verdict is exactly Benign, True Positive, "
        "False Positive, or Inconclusive. Write report content in English by default. Keep evidence limits explicit "
        "and label unsupported claims as gaps.\n\n" + "\n".join("## " + name for name in SECTIONS)
    )


def report_tools():
    from .ticket_investigation_contracts import tool
    return [tool("validate_investigation_report", "Check the current Markdown draft against the source project's seven sections and Verdict rules. Repair an invalid draft within this reporting turn, then return the complete valid Markdown.",
                 {"markdown": {"type": "string", "maxLength": MAX_REPORT_BYTES}}, ["markdown"], inspect_markdown)]
