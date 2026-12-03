// A parser for WoW SavedVariables files: a sequence of `Name = value` assignments whose values
// are Lua literals (nil, booleans, numbers, strings, tables). Nothing is executed.
//
// It never throws: parseSavedVariables returns { ok: false, error } for anything else, including
// a file the game is still writing, so the caller can simply try again on the next change.
//
// Strings are decoded byte-exact: the file is read as bytes, Lua escapes (\ddd, \xXX, \u{…})
// produce bytes, and each finished string is decoded as UTF-8, which is what the game writes.

export type LuaValue = null | boolean | number | string | LuaValue[] | { [key: string]: LuaValue }

export interface ParseOptions {
  /** Deepest table nesting accepted. Default 200. */
  maxDepth?: number
  /** Largest input accepted, in bytes. Default 64 MiB. */
  maxBytes?: number
}

export type ParseResult =
  | { ok: true; globals: Record<string, LuaValue> }
  | { ok: false; error: string }

const DEFAULT_MAX_DEPTH = 200
const DEFAULT_MAX_BYTES = 64 * 1024 * 1024

class LuaSyntaxError extends Error {}

/** Parse a SavedVariables file. Pass the raw bytes when you have them. */
export function parseSavedVariables(input: Uint8Array | string, options: ParseOptions = {}): ParseResult {
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : Buffer.from(input)
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  if (bytes.length > maxBytes) {
    return { ok: false, error: `input is ${bytes.length} bytes, over the ${maxBytes}-byte limit` }
  }
  // Skip a UTF-8 byte-order mark, then work on one char per byte.
  const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0
  const source = bytes.toString('latin1', start)

  try {
    return { ok: true, globals: new Parser(source, options.maxDepth ?? DEFAULT_MAX_DEPTH).chunk() }
  } catch (error) {
    if (error instanceof LuaSyntaxError) return { ok: false, error: error.message }
    if (error instanceof RangeError) return { ok: false, error: 'input is nested too deeply' }
    return { ok: false, error: `unexpected parser failure: ${String(error)}` }
  }
}

const isDigit = (c: number) => c >= 48 && c <= 57
const isHexDigit = (c: number) => isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102)
const isNameStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
const isNameChar = (c: number) => isNameStart(c) || isDigit(c)
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13)

const KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in',
  'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
])

type Key = string | number | boolean

class Parser {
  private pos = 0

  constructor(
    private readonly src: string,
    private readonly maxDepth: number,
  ) {}

  chunk(): Record<string, LuaValue> {
    const globals: Record<string, LuaValue> = {}
    for (;;) {
      this.skipTrivia()
      if (this.eof()) return globals
      if (this.peek() === 59 /* ; */) {
        this.pos++
        continue
      }
      const name = this.name()
      if (KEYWORDS.has(name)) this.fail(`expected a variable name, found the keyword "${name}"`)
      this.skipTrivia()
      this.expect(61 /* = */, `expected "=" after ${name}`)
      const value = this.value(0)
      // Assigning nil leaves the global unset, as in Lua.
      if (value === undefined) delete globals[name]
      else define(globals, name, value)
    }
  }

  /** A literal. Returns undefined for nil. */
  private value(depth: number): LuaValue | undefined {
    this.skipTrivia()
    const c = this.peek()
    if (c === 123 /* { */) return this.table(depth + 1)
    if (c === 34 /* " */ || c === 39 /* ' */) return this.quotedString()
    if (c === 91 /* [ */ && this.longBracketLevel() >= 0) return this.longString()
    if (c === 45 /* - */) {
      this.pos++
      this.skipTrivia()
      if (!this.startsNumber()) this.fail('expected a number after "-"')
      return -this.number()
    }
    if (this.startsNumber()) return this.number()
    if (isNameStart(c)) {
      const word = this.name()
      if (word === 'true') return true
      if (word === 'false') return false
      if (word === 'nil') return undefined
      this.fail(`expected a value, found "${word}" (only literals are allowed)`, -word.length)
    }
    if (this.eof()) this.fail('unexpected end of input: expected a value')
    this.fail(`unexpected character ${this.describe(c)}: expected a value`)
  }

  private table(depth: number): LuaValue {
    if (depth > this.maxDepth) this.fail(`tables nested deeper than ${this.maxDepth}`)
    this.pos++ // {
    const entries = new Map<Key, LuaValue>()
    let nextIndex = 1

    for (;;) {
      this.skipTrivia()
      if (this.peek() === 125 /* } */) {
        this.pos++
        break
      }
      if (this.eof()) this.fail('unexpected end of input: unclosed table')

      let key: Key | undefined
      let value: LuaValue | undefined
      const c = this.peek()

      if (c === 91 /* [ */ && this.longBracketLevel() < 0) {
        // [key] = value
        this.pos++
        const k = this.value(depth)
        if (k === undefined || k === null) this.fail('a table key cannot be nil')
        if (typeof k === 'number' && Number.isNaN(k)) this.fail('a table key cannot be NaN')
        if (typeof k === 'object') this.fail('table keys must be strings, numbers or booleans')
        key = k
        this.skipTrivia()
        this.expect(93 /* ] */, 'expected "]" after a table key')
        this.skipTrivia()
        this.expect(61 /* = */, 'expected "=" after a table key')
        value = this.value(depth)
      } else if (isNameStart(c) && this.isNameAssignment()) {
        // name = value
        key = this.name()
        this.skipTrivia()
        this.pos++ // =
        value = this.value(depth)
      } else {
        // positional value
        key = nextIndex++
        value = this.value(depth)
      }

      if (value === undefined) entries.delete(key)
      else entries.set(key, value)

      this.skipTrivia()
      const sep = this.peek()
      if (sep === 44 /* , */ || sep === 59 /* ; */) this.pos++
      else if (sep !== 125 /* } */) {
        if (this.eof()) this.fail('unexpected end of input: unclosed table')
        this.fail(`expected "," or "}" in a table, found ${this.describe(sep)}`)
      }
    }
    return toJsValue(entries)
  }

  /** At a name: is it `name =` (a field) rather than a value like `true`? */
  private isNameAssignment(): boolean {
    const save = this.pos
    this.name()
    this.skipTrivia()
    const result = this.peek() === 61 /* = */ && this.src.charCodeAt(this.pos + 1) !== 61
    this.pos = save
    return result
  }

  private name(): string {
    const start = this.pos
    if (!isNameStart(this.peek())) {
      if (this.eof()) this.fail('unexpected end of input: expected a name')
      this.fail(`expected a name, found ${this.describe(this.peek())}`)
    }
    while (isNameChar(this.peek())) this.pos++
    return this.src.slice(start, this.pos)
  }

  private startsNumber(): boolean {
    const c = this.peek()
    return isDigit(c) || (c === 46 /* . */ && isDigit(this.src.charCodeAt(this.pos + 1)))
  }

  private number(): number {
    const start = this.pos
    let value: number
    if (this.peek() === 48 && (this.src.charCodeAt(this.pos + 1) | 32) === 120 /* 0x */) {
      this.pos += 2
      const digitsStart = this.pos
      while (isHexDigit(this.peek())) this.pos++
      if (this.pos === digitsStart) this.fail('malformed hexadecimal number', start - this.pos)
      value = Number.parseInt(this.src.slice(digitsStart, this.pos), 16)
    } else {
      while (isDigit(this.peek())) this.pos++
      if (this.peek() === 46 /* . */) {
        this.pos++
        while (isDigit(this.peek())) this.pos++
      }
      if ((this.peek() | 32) === 101 /* e */) {
        this.pos++
        if (this.peek() === 43 || this.peek() === 45) this.pos++
        const expStart = this.pos
        while (isDigit(this.peek())) this.pos++
        if (this.pos === expStart) this.fail('malformed number exponent', start - this.pos)
      }
      value = Number(this.src.slice(start, this.pos))
    }
    if (isNameChar(this.peek()) || this.peek() === 46) {
      this.fail(`malformed number "${this.src.slice(start, this.pos + 1)}"`, start - this.pos)
    }
    if (!Number.isFinite(value)) this.fail('number out of range', start - this.pos)
    return value
  }

  private quotedString(): string {
    const quote = this.peek()
    const start = this.pos
    this.pos++
    let out = ''
    for (;;) {
      if (this.eof()) this.fail('unfinished string', start - this.pos)
      const c = this.peek()
      if (c === quote) {
        this.pos++
        return decodeUtf8(out)
      }
      if (c === 10 || c === 13) this.fail('unfinished string (line break inside quotes)', start - this.pos)
      if (c !== 92 /* \ */) {
        // Copy a run of plain characters at once.
        const runStart = this.pos
        while (!this.eof()) {
          const d = this.peek()
          if (d === quote || d === 92 || d === 10 || d === 13) break
          this.pos++
        }
        out += this.src.slice(runStart, this.pos)
        continue
      }
      this.pos++ // backslash
      const e = this.peek()
      switch (e) {
        case 110: out += '\n'; this.pos++; break // n
        case 116: out += '\t'; this.pos++; break // t
        case 114: out += '\r'; this.pos++; break // r
        case 97: out += '\x07'; this.pos++; break // a
        case 98: out += '\b'; this.pos++; break // b
        case 102: out += '\f'; this.pos++; break // f
        case 118: out += '\v'; this.pos++; break // v
        case 92: out += '\\'; this.pos++; break
        case 34: out += '"'; this.pos++; break
        case 39: out += "'"; this.pos++; break
        case 10:
        case 13: {
          // backslash-newline is a newline; \r\n and \n\r count once
          this.pos++
          const next = this.peek()
          if ((next === 10 || next === 13) && next !== e) this.pos++
          out += '\n'
          break
        }
        case 120: { // xXX
          const hex = this.src.slice(this.pos + 1, this.pos + 3)
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) this.fail('malformed \\x escape')
          out += String.fromCharCode(Number.parseInt(hex, 16))
          this.pos += 3
          break
        }
        case 122: // z: skip the following whitespace
          this.pos++
          while (isSpace(this.peek())) this.pos++
          break
        case 117: { // u{XXX}
          const match = /^u\{([0-9a-fA-F]{1,8})\}/.exec(this.src.slice(this.pos, this.pos + 12))
          if (!match) this.fail('malformed \\u{…} escape')
          const codePoint = Number.parseInt(match[1]!, 16)
          if (codePoint > 0x10ffff) this.fail('\\u{…} escape out of range')
          out += Buffer.from(String.fromCodePoint(codePoint), 'utf8').toString('latin1')
          this.pos += match[0].length
          break
        }
        default: {
          if (!isDigit(e)) {
            if (this.eof()) this.fail('unfinished string', start - this.pos)
            this.fail(`invalid escape "\\${String.fromCharCode(e)}"`)
          }
          let digits = ''
          while (digits.length < 3 && isDigit(this.peek())) {
            digits += String.fromCharCode(this.peek())
            this.pos++
          }
          const byte = Number(digits)
          if (byte > 255) this.fail(`escape "\\${digits}" is over 255`)
          out += String.fromCharCode(byte)
        }
      }
    }
  }

  /** At "[": the level of a long bracket ([[ is 0, [=[ is 1 …), or -1 if this is not one. */
  private longBracketLevel(): number {
    let p = this.pos + 1
    let level = 0
    while (this.src.charCodeAt(p) === 61 /* = */) {
      level++
      p++
    }
    return this.src.charCodeAt(p) === 91 /* [ */ ? level : -1
  }

  private longString(): string {
    const start = this.pos
    const level = this.longBracketLevel()
    this.pos += level + 2
    // A line break right after the opening bracket is not part of the string.
    const first = this.peek()
    if (first === 13 || first === 10) {
      this.pos++
      const second = this.peek()
      if ((second === 13 || second === 10) && second !== first) this.pos++
    }
    const close = ']' + '='.repeat(level) + ']'
    const end = this.src.indexOf(close, this.pos)
    if (end < 0) this.fail('unfinished long string', start - this.pos)
    const text = this.src.slice(this.pos, end)
    this.pos = end + close.length
    return decodeUtf8(text)
  }

  /** Whitespace and comments. */
  private skipTrivia(): void {
    for (;;) {
      const c = this.peek()
      if (isSpace(c)) {
        this.pos++
      } else if (c === 45 /* - */ && this.src.charCodeAt(this.pos + 1) === 45) {
        this.pos += 2
        if (this.peek() === 91 /* [ */ && this.longBracketLevel() >= 0) {
          this.longString() // a block comment
        } else {
          while (!this.eof() && this.peek() !== 10 && this.peek() !== 13) this.pos++
        }
      } else {
        return
      }
    }
  }

  private expect(code: number, message: string): void {
    if (this.peek() !== code) {
      if (this.eof()) this.fail(`unexpected end of input: ${message}`)
      this.fail(`${message}, found ${this.describe(this.peek())}`)
    }
    this.pos++
  }

  private peek(): number {
    return this.src.charCodeAt(this.pos) // NaN at the end, which matches nothing
  }

  private eof(): boolean {
    return this.pos >= this.src.length
  }

  private describe(c: number): string {
    return c >= 33 && c <= 126 ? `"${String.fromCharCode(c)}"` : `byte 0x${c.toString(16).padStart(2, '0')}`
  }

  private fail(message: string, offset = 0): never {
    const at = Math.max(0, Math.min(this.src.length, this.pos + offset))
    let line = 1
    let lineStart = 0
    for (let i = 0; i < at; i++) {
      if (this.src.charCodeAt(i) === 10) {
        line++
        lineStart = i + 1
      }
    }
    throw new LuaSyntaxError(`line ${line}, column ${at - lineStart + 1}: ${message}`)
  }
}

/** Byte string (one char per byte) to text. Invalid UTF-8 becomes U+FFFD, never an error. */
function decodeUtf8(latin1: string): string {
  // Fast path: plain ASCII needs no decoding.
  // eslint-disable-next-line no-control-regex
  return /^[\x00-\x7f]*$/.test(latin1) ? latin1 : Buffer.from(latin1, 'latin1').toString('utf8')
}

/** Set an own property, even for keys like "__proto__". */
function define(target: Record<string, LuaValue>, key: string, value: LuaValue): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

/**
 * A Lua table as JSON-shaped data: a sequence 1..n becomes an array, anything else an object
 * with string keys. An empty table is an empty object.
 */
function toJsValue(entries: Map<Key, LuaValue>): LuaValue {
  const size = entries.size
  if (size > 0) {
    let isSequence = true
    for (let i = 1; i <= size; i++) {
      if (!entries.has(i)) {
        isSequence = false
        break
      }
    }
    if (isSequence) {
      const array: LuaValue[] = []
      for (let i = 1; i <= size; i++) array.push(entries.get(i)!)
      return array
    }
  }
  const object: Record<string, LuaValue> = {}
  for (const [key, value] of entries) define(object, String(key), value)
  return object
}
