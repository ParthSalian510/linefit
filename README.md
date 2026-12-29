# Linefit

Paste your log lines and a Fluent Bit parser. Linefit shows which lines do not fit, and where each one stops.

**[Open Linefit](https://parthsalian510.github.io/linefit/)**. There is nothing to install and no account.

![Four of five SSH log lines fit. The fifth has a red mark where the parser expected Accepted or Failed.](docs/linefit.png)

## Why

When a line does not fit a Fluent Bit parser, it is hard to see why. A general regex tester can show whether a pattern matches, but it does not know Fluent Bit's own rules. For example, Fluent Bit leaves out empty fields, uses the time of arrival when a time does not match `Time_Format`, and throws away records dated before 1970.

Linefit follows those rules.

## What you can do

- Paste lines or drop a file, up to 10,000 lines or 5 MB.
- Paste a `[PARSER]` block or a bare pattern, in any of Fluent Bit's four formats: `regex`, `json`, `logfmt` and `ltsv`.
- Start from a ready-made one: nginx, Kubernetes ingress-nginx, Apache access and error logs, syslog (RFC 3164 and RFC 5424), SSH logins, Docker JSON, containerd and CRI-O, application JSON, logfmt or LTSV.
- Test nested JSON. Each nested field gets its own column, such as `http.status`, and `Decode_Field json` or `Decode_Field_As json` reads JSON that sits inside a text field, such as Docker's `log`.
- Let it find which ready-made parser fits your lines best.
- See the fields and the record time of every line that fits.
- Download the parser as `.conf` or `.yaml`, or copy the `.conf`.

## Your logs stay with you

Everything runs in your browser tab. The page's security policy blocks all outgoing connections, so it is not able to send your lines anywhere. You can check: load the page, turn off your network, and it still works.

## Can you trust the answer?

Linefit does not run Fluent Bit. It does the matching again in the browser, so it has to prove that it agrees. On every change, GitHub starts real Fluent Bit 5.2.2 and compares the two on more than 100,000 lines, many of them broken on purpose. One difference fails the check.

When Linefit does not understand part of a parser, it says so and does not guess.

It does not handle these yet:

- multi-line logs
- decoders other than `json`, and more than one decoder line in a parser
- `Time_Strict Off`
- some rarer pattern syntax

Found a line where Fluent Bit disagrees? That is the most useful report you can send. [Tell me about it](https://github.com/ParthSalian510/linefit/issues/new/choose), with made-up values in place of real ones.

## Help out

The easiest way is to add a parser for a log you know. It takes three small files and no programming. [CONTRIBUTING.md](CONTRIBUTING.md) shows each step.

## Run it yourself

You need [Node.js](https://nodejs.org) 24 or newer.

```
npm install
npm run dev      # the page, on this computer
npm test         # quick tests
npm run truth    # the comparison with real Fluent Bit, needs Docker
```

| Folder | What is in it |
| --- | --- |
| `core/` | Reading parsers, matching, times, and finding where a line stops |
| `web/` | The page |
| `packs/` | The ready-made parsers, with sample lines |
| `truth/` | The comparison with real Fluent Bit |

## How it was made

Claude, an AI model, wrote most of the code, the tests and this text. I chose the problem and the design, and I decide what goes in. That is one more reason the comparison with real Fluent Bit matters: it does not depend on who wrote the code.

## Licence

[Apache-2.0](LICENSE), the same as Fluent Bit. Some ready-made parsers come from Fluent Bit's own `parsers.conf`, and each one says so. Linefit is an independent project, not part of Fluent Bit.
