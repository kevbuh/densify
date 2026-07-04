import io
import sys
import tokenize

def collapse_with_black(src: str) -> str:
    try:
        import black
    except Exception:
        return src
    try:
        return black.format_str(src, mode=black.Mode(magic_trailing_comma=False, line_length=150))
    except Exception:
        # Syntax error / partial doc: leave as-is, still do blank-line pass.
        return src

def protected_lines(src: str) -> set:
    """Line numbers (1-based) that fall inside a string token."""
    protected = set()
    try:
        for tok in tokenize.generate_tokens(io.StringIO(src).readline):
            name = tokenize.tok_name.get(tok.type, "")
            if tok.type == tokenize.STRING or name.startswith("FSTRING"):
                for ln in range(tok.start[0], tok.end[0] + 1):
                    protected.add(ln)
    except (tokenize.TokenError, IndentationError, SyntaxError):
        pass
    return protected

def strip_blank_lines(src: str) -> str:
    protected = protected_lines(src)
    lines = src.splitlines(keepends=True)
    n = len(lines)
    out = []
    for i, line in enumerate(lines):
        lineno = i + 1
        if line.strip() == "" and lineno not in protected:
            # Look at the next non-blank line to decide.
            j = i + 1
            while j < n and lines[j].strip() == "":
                j += 1
            if j < n:
                nxt = lines[j]
                indent = len(nxt) - len(nxt.lstrip())
                if indent > 0:
                    continue  # blank inside an indented block -> drop
            # Top-level blank: keep at most one in a row.
            if out and out[-1].strip() == "":
                continue
            out.append(line)
        else:
            out.append(line)
    return "".join(out)

def main() -> None:
    src = sys.stdin.read()
    src = collapse_with_black(src)
    src = strip_blank_lines(src)
    sys.stdout.write(src)

if __name__ == "__main__":
    main()
