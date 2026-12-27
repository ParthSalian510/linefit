# Contributing

Thank you for helping. Questions are welcome too: [open an issue](https://github.com/ParthSalian510/linefit/issues/new/choose).

## One rule first

**Never paste real logs**, in an issue, a pull request or a sample file. Do not use your employer's or a customer's parsers either. Make up the values:

| Instead of | Use |
| --- | --- |
| IP addresses | `192.0.2.x`, `198.51.100.x`, `203.0.113.x`, or `2001:db8::x` |
| Email and web addresses | `example.com` |
| Host names | `web01`, `db01` |
| People | a made-up first name |

A test looks for real-looking IPv4 addresses, email addresses and phone numbers, but it cannot catch everything. Please read your lines once more before you send them.

## Add a parser

A ready-made parser is called a pack. It is a folder in `packs/` with three files, and the page finds it by itself.

**1. Get the project.** Fork it on GitHub, download your fork, then run `npm install`. You need [Node.js](https://nodejs.org) 24 or newer.

**2. Make a folder** in `packs/`, named after the log in small letters, such as `packs/haproxy`.

**3. Add `parser.conf`** with one `[PARSER]` block. Start with a comment that says where the pattern comes from.

```
# Written for Linefit.
[PARSER]
    Name        haproxy
    Format      regex
    Regex       ^(?<time>...) (?<host>[^ ]+) ...$
    Time_Key    time
    Time_Format %d/%b/%Y:%H:%M:%S
```

You may copy a pattern only if its licence allows it. Say which project and licence it came from.

**4. Add `lines.log`** with about five made-up lines. Most should fit. At least one should not, because people learn from seeing where it stops.

**5. Make the third file**, `expected.json`:

```
npm run packs
```

This writes down what Linefit reads from each line. **Open the file and check it.** Are the fields right? Is the time right? This is the part that needs someone who knows the log. If anything looks wrong, fix the pattern and run it again.

**6. Test it, and look at it.**

```
npm test
npm run dev
```

**7. Open a pull request.** GitHub then runs your lines through real Fluent Bit too. If the two disagree, the check shows the line and both answers. That may be a mistake in Linefit and not in your pack, so ask if you are not sure.

**Cannot run Node?** Send `parser.conf` and `lines.log` only and say so. The check will fail, and I will add the third file.

## Change the code

- Write a test that fails first, then the fix.
- When Linefit cannot be sure what Fluent Bit would do, refuse with a plain message. Never guess.
- If you change matching or times, add a case to `truth/cases/`: a folder with a `parser.conf` and a `lines.log`. Real Fluent Bit decides the right answer.
- Run `npm run types`, `npm test` and `npm run build` before you open a pull request. `npm run truth` needs Docker, and GitHub runs it for you.
- For anything big, open an issue first, so that nobody does work that cannot go in.

Using an AI tool is fine. Check what it wrote, and be ready to explain it.

By contributing, you agree that your work is shared under the [Apache-2.0 licence](LICENSE) and that you will follow the [code of conduct](CODE_OF_CONDUCT.md).
