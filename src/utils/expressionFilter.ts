type TokenType = 'IDENT' | 'NUMBER' | 'STRING' | 'OP' | 'LPAREN' | 'RPAREN' | 'EOF';
interface Token {
  type: TokenType;
  value: string;
}

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'LPAREN', value: '(' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'RPAREN', value: ')' });
      i += 1;
      continue;
    }
    const two = input.slice(i, i + 2);
    if (['&&', '||', '==', '!=', '>=', '<='].includes(two)) {
      tokens.push({ type: 'OP', value: two });
      i += 2;
      continue;
    }
    if (['>', '<', '!', '='].includes(ch)) {
      tokens.push({ type: 'OP', value: ch === '=' ? '==' : ch });
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let str = '';
      while (i < input.length && input[i] !== quote) {
        if (input[i] === '\\' && i + 1 < input.length) {
          str += input[i + 1];
          i += 2;
        } else {
          str += input[i];
          i += 1;
        }
      }
      if (i >= input.length) throw new Error('Unterminated string literal');
      i += 1;
      tokens.push({ type: 'STRING', value: str });
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(input[i + 1] || ''))) {
      let num = ch;
      i += 1;
      while (i < input.length && /[0-9.]/.test(input[i])) {
        num += input[i];
        i += 1;
      }
      tokens.push({ type: 'NUMBER', value: num });
      continue;
    }
    if (/[a-zA-Z_$`]/.test(ch)) {
      if (ch === '`') {
        i += 1;
        let ident = '';
        while (i < input.length && input[i] !== '`') {
          ident += input[i];
          i += 1;
        }
        i += 1;
        tokens.push({ type: 'IDENT', value: ident });
      } else {
        let ident = '';
        while (i < input.length && /[a-zA-Z0-9_.$]/.test(input[i])) {
          ident += input[i];
          i += 1;
        }
        const lower = ident.toLowerCase();
        if (lower === 'and') tokens.push({ type: 'OP', value: '&&' });
        else if (lower === 'or') tokens.push({ type: 'OP', value: '||' });
        else if (lower === 'not') tokens.push({ type: 'OP', value: '!' });
        else if (lower === 'contains') tokens.push({ type: 'OP', value: 'contains' });
        else tokens.push({ type: 'IDENT', value: ident });
      }
      continue;
    }
    throw new Error(`Unexpected character "${ch}" at position ${i}`);
  }
  tokens.push({ type: 'EOF', value: '' });
  return tokens;
}

type EvalFn = (row: Record<string, unknown>) => unknown;

export function compileExpressionFilter(expression: string): (row: Record<string, unknown>) => boolean {
  const trimmed = expression.trim();
  if (!trimmed) return () => true;
  const tokens = tokenize(trimmed);
  let pos = 0;

  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseOr = (): EvalFn => {
    let left = parseAnd();
    while (peek().type === 'OP' && peek().value === '||') {
      consume();
      const right = parseAnd();
      const l = left;
      left = (row) => Boolean(l(row)) || Boolean(right(row));
    }
    return left;
  };

  const parseAnd = (): EvalFn => {
    let left = parseUnary();
    while (peek().type === 'OP' && peek().value === '&&') {
      consume();
      const right = parseUnary();
      const l = left;
      left = (row) => Boolean(l(row)) && Boolean(right(row));
    }
    return left;
  };

  const parseUnary = (): EvalFn => {
    if (peek().type === 'OP' && peek().value === '!') {
      consume();
      const operand = parseUnary();
      return (row) => !Boolean(operand(row));
    }
    return parseComparison();
  };

  const parseComparison = (): EvalFn => {
    const left = parsePrimary();
    if (
      peek().type === 'OP' &&
      ['==', '!=', '>', '>=', '<', '<=', 'contains'].includes(peek().value)
    ) {
      const op = consume().value;
      const right = parsePrimary();
      return (row) => {
        const a = left(row);
        const b = right(row);
        if (op === 'contains') {
          if (a === null || a === undefined) return false;
          return String(a).toLowerCase().includes(String(b ?? '').toLowerCase());
        }
        if (op === '==') return a == b || String(a ?? '') === String(b ?? '');
        if (op === '!=') return !(a == b || String(a ?? '') === String(b ?? ''));
        const na = Number(a);
        const nb = Number(b);
        const cmp = !Number.isNaN(na) && !Number.isNaN(nb) ? na - nb : String(a ?? '').localeCompare(String(b ?? ''));
        if (op === '>') return cmp > 0;
        if (op === '>=') return cmp >= 0;
        if (op === '<') return cmp < 0;
        return cmp <= 0;
      };
    }
    return left;
  };

  const parsePrimary = (): EvalFn => {
    const tok = peek();
    if (tok.type === 'LPAREN') {
      consume();
      const inner = parseOr();
      if (peek().type !== 'RPAREN') throw new Error('Expected ")"');
      consume();
      return inner;
    }
    if (tok.type === 'NUMBER') {
      consume();
      const num = Number(tok.value);
      return () => num;
    }
    if (tok.type === 'STRING') {
      consume();
      const str = tok.value;
      return () => str;
    }
    if (tok.type === 'IDENT') {
      consume();
      if (tok.value === 'true') return () => true;
      if (tok.value === 'false') return () => false;
      if (tok.value === 'null') return () => null;
      const key = tok.value;
      return (row) => row[key];
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  };

  const fn = parseOr();
  if (peek().type !== 'EOF') {
    throw new Error(`Unexpected trailing token "${peek().value}"`);
  }
  return (row) => Boolean(fn(row));
}
