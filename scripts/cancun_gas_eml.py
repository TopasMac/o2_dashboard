"""Decode one offline MIME sample, without opening links or saving attachments."""
import json
import sys
from email import policy
from email.parser import BytesParser

if __name__ == "__main__":
    raw = sys.stdin.buffer.read(2_000_001)
    if len(raw) > 2_000_000:
        sys.exit(1)
    message = BytesParser(policy=policy.default).parsebytes(raw)
    body = message.get_body(preferencelist=("html",))
    if not body or len(message.get_all("From", [])) != 1 or len(message["From"].addresses) != 1:
        sys.exit(1)
    date = message["Date"].datetime
    if not date.tzinfo:
        sys.exit(1)
    print(json.dumps({
        "from": message["From"].addresses[0].addr_spec,
        "subject": str(message["Subject"]),
        "received_at": date.isoformat(),
        "html": body.get_content(),
    }))
