# pi-session-logger

Lightweight session activity logger for [Pi](https://github.com/earendil-works/pi-coding-agent).

Hooks into Pi lifecycle events and writes structured markdown logs to `<project>/.pi/session-log/`. Captures:

- User prompts
- Assistant thinking blocks
- Tool calls with arguments and (truncated) results

**No LLM calls** — pure text extraction, zero token cost.

## Author

Coded by **Qwen3.6-27B + [pi.dev](https://pi.dev)**

## Install

```bash
pi install git:github.com/tavasti/pi-session-logger
```

## Usage

Once installed, the extension runs automatically. Each Pi session creates a timestamped markdown file in `.pi/session-log/` within your project directory.

### View latest log

```
/session-log
```

Opens the most recent session log in the current conversation.

## Log Format

Each log file contains:

- **Header** — timestamp and working directory
- **Prompts** — user input with timestamps
- **Thinking** — assistant's reasoning blocks (in code fences)
- **Tool Calls** — tool name, arguments, and output (truncated to 1000 chars)
- **Footer** — session end reason and timestamp

## License

MIT
