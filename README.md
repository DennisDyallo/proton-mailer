# proton-mailer

A CLI tool for sending and reading emails through [Proton Mail Bridge](https://proton.me/mail/bridge) using Bun. Supports HTML formatting, file attachments, multiple recipients, CC/BCC, and all your registered Proton email addresses. Reading commands output structured JSON to stdout, designed for agent (LLM/CLI) consumption.

## Prerequisites

- [Bun](https://bun.sh) runtime
- [Proton Mail Bridge](https://proton.me/mail/bridge) running locally

## Setup

### 1. Install dependencies

```bash
cd ~/Code/proton-mailer
bun install
```

### 2. Configure environment variables

The CLI reads all configuration from environment variables. Add these to `~/.env` (or your preferred location):

```bash
# SMTP/IMAP ports (defaults shown)
export PROTON_SMTP_PORT=1025
export PROTON_IMAP_PORT=1143

# Connection settings
export PROTON_COMMON_HOSTNAME=127.0.0.1
export PROTON_COMMON_SECURITY=STARTTLS

# Semicolon-separated list of your Proton email addresses
export PROTON_COMMON_USERNAMES=you@example.com;alias@example.com

# Bridge-generated password (found in Proton Mail Bridge app → account settings)
export PROTON_COMMON_PASSWORD=your-bridge-password
```

Load them before using the CLI:

```bash
source ~/.env
```

## Usage

```bash
bun run src/cli.ts <command> [options]
```

### Commands

#### `accounts` — List available sender addresses

```bash
bun run src/cli.ts accounts
```

Prints all email addresses from `PROTON_COMMON_USERNAMES`.

#### `send` — Send an email

```bash
bun run src/cli.ts send [options]
```

| Option | Required | Description |
|---|---|---|
| `-f, --from <email>` | ✅ | Sender address (must be in your registered accounts) |
| `-t, --to <emails...>` | ✅ | One or more recipient addresses |
| `-s, --subject <subject>` | ✅ | Email subject line |
| `-b, --body <text>` | ❌¹ | Inline email body (plain text or HTML) |
| `-F, --file <path>` | ❌¹ | Read body from a file (`.html` files auto-enable HTML mode) |
| `--html` | ❌ | Treat body as HTML (auto-set when using `-F` with `.html` files) |
| `-a, --attach <files...>` | ❌ | One or more file paths to attach |
| `--cc <emails...>` | ❌ | CC recipients |
| `--bcc <emails...>` | ❌ | BCC recipients |
| `--reply-to <email>` | ❌ | Reply-To address |

¹ One of `--body` or `--file` is required.

### Examples

**Plain text email:**

```bash
bun run src/cli.ts send \
  -f you@example.com \
  -t recipient@example.com \
  -s "Quick note" \
  -b "Hey, just checking in!"
```

**HTML email from file with attachments:**

```bash
bun run src/cli.ts send \
  -f you@example.com \
  -t recipient@example.com \
  -s "Monthly Report" \
  -F ./email.html \
  -a ./report.pdf ./chart.png
```

**Multiple recipients with CC and BCC:**

```bash
bun run src/cli.ts send \
  -f you@example.com \
  -t alice@example.com bob@example.com \
  --cc carol@example.com \
  --bcc dave@example.com \
  -s "Team Update" \
  -b "Hi all, here's the latest."
```

## Reading Email (Agent-Optimized)

All read commands output **JSON to stdout** and diagnostics to stderr, making them ideal for agent/LLM consumption. By default, commands query all registered accounts (unified inbox).

#### `inbox` — List recent messages

```bash
bun run src/cli.ts inbox [options]
```

| Option | Default | Description |
|---|---|---|
| `-l, --limit <n>` | 20 | Max messages per account |
| `-u, --unread` | false | Only unread messages |
| `--since <date>` | — | Messages since ISO date (e.g. `2024-01-01`) |
| `--from <address>` | — | Filter by sender |
| `--folder <name>` | INBOX | `INBOX` or `Sent` |
| `--account <email>` | all | Query a single account |

**Output shape:**
```json
[{ "account": "...", "messages": [{ "uid", "from", "to", "subject", "date", "flags", "hasAttachments" }] }]
```

#### `read <uid>` — Fetch full message

```bash
bun run src/cli.ts read <uid> --account <email> [options]
```

| Option | Default | Description |
|---|---|---|
| `--account <email>` | required | Which account owns this message |
| `--folder <name>` | INBOX | `INBOX` or `Sent` |
| `--prefer <format>` | text | `text` or `html` body preference |
| `--include-attachments` | false | Include base64 attachment data |

**Output shape:**
```json
{ "uid", "from", "to", "cc", "subject", "date", "body", "bodyFormat", "attachments": [{ "filename", "contentType", "size", "data?" }] }
```

#### `search <query>` — Search by subject/body

```bash
bun run src/cli.ts search "keyword" [options]
```

| Option | Default | Description |
|---|---|---|
| `-l, --limit <n>` | 20 | Max results per account |
| `--folder <name>` | INBOX | `INBOX` or `Sent` |
| `--account <email>` | all | Search a single account |
| `--since <date>` | — | Messages since ISO date |

Output shape is the same as `inbox`.

### Agent Usage Examples

```bash
# Get unread emails across all accounts
bun run src/cli.ts inbox --unread | jq '.[] | .messages[]'

# Read a specific message
bun run src/cli.ts read 42 --account you@example.com

# Search for emails about "invoice" in the last month
bun run src/cli.ts search "invoice" --since 2026-02-20

# Pipe to an agent for processing
bun run src/cli.ts inbox --limit 5 --unread | my-agent process-emails
```

## Project Structure

```
proton-mailer/
├── src/
│   ├── cli.ts      # CLI entry point — argument parsing and command routing
│   ├── config.ts   # Reads and validates environment variables
│   ├── imap.ts     # IMAP connection, fetch, and search via imapflow
│   └── send.ts     # SMTP transport and email dispatch via nodemailer
├── package.json
└── README.md
```

## How It Works

1. **Config** (`config.ts`) loads Bridge credentials and connection details from environment variables.
2. **Send** (`send.ts`) creates a nodemailer SMTP transport pointing at Bridge's local server, validates the sender address against registered accounts, resolves attachments with MIME type detection, and dispatches the email.
3. **IMAP** (`imap.ts`) connects to Bridge's IMAP server via imapflow, iterates over accounts, and returns structured JSON for inbox listing, message reading, and search. Uses `mailparser` for MIME parsing.
4. **CLI** (`cli.ts`) uses [Commander](https://github.com/tj/commander.js) to parse arguments and wire everything together.

The Bridge handles encryption, signing, and delivery to Proton's servers — this tool simply speaks SMTP/IMAP to Bridge on `localhost`.
