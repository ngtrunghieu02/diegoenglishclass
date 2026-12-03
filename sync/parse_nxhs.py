import datetime as dt
import json
import re
import sys

import openpyxl

def text(value):
    return str(value).strip() if value is not None else ""

def date(value):
    return value.date().isoformat() if isinstance(value, dt.datetime) else value.isoformat() if isinstance(value, dt.date) else ""

def month(value):
    if date(value):
        return date(value)[:7]
    value = text(value)
    for pattern, reverse in [(r"(\d{4})-(\d{1,2})", False), (r"(\d{1,2})/(\d{4})", True)]:
        match = re.fullmatch(pattern, value)
        if match:
            year, month = map(int, reversed(match.groups()) if reverse else match.groups())
            if 1 <= month <= 12:
                return f"{year:04d}-{month:02d}"
    return ""

def rows(sheet, first, last):
    return list(sheet.iter_rows(min_row=first, max_col=last, values_only=True))

def convert(path, revision):
    book = openpyxl.load_workbook(path, data_only=True, read_only=True)
    roster = rows(book["Danh sách HS"], 5, 6)
    lessons = rows(book["Nhận xét theo buổi"], 1, 15)
    monthly = rows(book["Nhận xét tháng"], 3, 10)
    if "Student/" not in text(roster[0][1]) or "Date" not in text(lessons[0][0]) or "Month/" not in text(monthly[0][0]):
        raise ValueError("Workbook headers do not match NXHS")
    return {
        "revision": revision,
        "schema": 2,
        "students": [[text(x) for x in row[1:6]] for row in roster[1:] if row[1] and row[2]],
        "lessons": [[date(row[0]), *[text(x) for x in row[1:3]], *[text(x) for x in row[4:15]], month(row[3])]
                    for row in lessons[1:] if date(row[0]) and row[1] and row[2]],
        "monthly": [[date(row[0])[:7], *[text(x) for x in row[1:10]]]
                    for row in monthly[1:] if date(row[0]) and row[1] and any(row[3:10])]
    }

if __name__ == "__main__":
    print(json.dumps(convert(*sys.argv[1:]), ensure_ascii=False, separators=(",", ":")))
