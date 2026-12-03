import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { parseSavedVariables, type ParseResult } from '../src/lua.js'

function ok(result: ParseResult) {
  if (!result.ok) throw new Error(`expected success, got: ${result.error}`)
  return result.globals
}

function fails(input: string | Uint8Array, pattern?: RegExp) {
  const result = parseSavedVariables(input)
  expect(result.ok).toBe(false)
  if (!result.ok && pattern) expect(result.error).toMatch(pattern)
}

describe('parseSavedVariables: what WoW writes', () => {
  it('parses the fixture (written by addon/tests/run.py)', () => {
    const globals = ok(parseSavedVariables(readFileSync(new URL('./fixtures/addon-output.lua', import.meta.url))))
    const db = globals.PepperDB as Record<string, any>
    expect(db.schema).toBe(1)
    const main = db.characters['Player-91-0A1B2C3D']
    expect(main.name).toBe('Origami Dolphin')
    expect(main.equipped.items[1]).toEqual({ slot: 5, id: 16897, ench: 1891, enchText: '+4 All Stats' })
    expect(db.characters['Player-91-0BBBBBBB'].mail.items).toEqual({})
    expect(db.guilds['PvE/DGG'].members[0].name).toBe('Origami Dolphin')
  })

  it('reads several globals, and nil leaves one unset', () => {
    expect(ok(parseSavedVariables('A = 1\nB = "x"\nC = nil\n'))).toEqual({ A: 1, B: 'x' })
  })

  it('treats an empty or blank file as no globals', () => {
    expect(ok(parseSavedVariables(''))).toEqual({})
    expect(ok(parseSavedVariables('\n\r\n  \t'))).toEqual({})
    expect(ok(parseSavedVariables(new Uint8Array()))).toEqual({})
  })

  it('skips comments of both kinds', () => {
    const source = '-- line comment\n--[[ block\n comment ]] A = --[==[ x ]==] 5 -- trailing\n'
    expect(ok(parseSavedVariables(source))).toEqual({ A: 5 })
  })

  it('skips a UTF-8 byte-order mark', () => {
    expect(ok(parseSavedVariables(Buffer.from('\ufeffA = 1', 'utf8')))).toEqual({ A: 1 })
  })
})

describe('parseSavedVariables: values', () => {
  const value = (literal: string) => ok(parseSavedVariables(`V = ${literal}`)).V

  it('numbers', () => {
    expect(value('42')).toBe(42)
    expect(value('-7')).toBe(-7)
    expect(value('3.25')).toBe(3.25)
    expect(value('.5')).toBe(0.5)
    expect(value('1e3')).toBe(1000)
    expect(value('-1.5E-2')).toBe(-0.015)
    expect(value('0xff')).toBe(255)
    expect(value('1796281805')).toBe(1796281805)
  })

  it('booleans', () => {
    expect(value('true')).toBe(true)
    expect(value('false')).toBe(false)
  })

  it('string escapes', () => {
    expect(value(String.raw`"a\"b\\c\nd\te"`)).toBe('a"b\\c\nd\te')
    expect(value(String.raw`'it\'s'`)).toBe("it's")
    expect(value(String.raw`"\65\066\x43"`)).toBe('ABC')
    expect(value(String.raw`"a\z   
       b"`)).toBe('ab')
    expect(value(String.raw`"\u{48}\u{e9}"`)).toBe('Hé')
    expect(value('"line\\\nbreak"')).toBe('line\nbreak')
  })

  it('decodes UTF-8, raw or escaped byte by byte', () => {
    expect(value('"Åsa"')).toBe('Åsa')
    expect(value(String.raw`"\195\133sa"`)).toBe('Åsa')
  })

  it('replaces invalid UTF-8 instead of failing', () => {
    expect(value(String.raw`"\255"`)).toBe('\ufffd')
  })

  it('long strings', () => {
    expect(value('[[hello]]')).toBe('hello')
    expect(value('[==[a]]b]==]')).toBe('a]]b')
    expect(value('[[\nfirst newline dropped]]')).toBe('first newline dropped')
  })

  it('tables: sequences become arrays, the rest objects', () => {
    expect(value('{ 1, 2, 3 }')).toEqual([1, 2, 3])
    expect(value('{ [1] = "a", [2] = "b" }')).toEqual(['a', 'b'])
    expect(value('{ [2] = "b" }')).toEqual({ '2': 'b' })
    expect(value('{ x = 1; y = 2, }')).toEqual({ x: 1, y: 2 })
    expect(value('{ ["a b"] = true, [true] = 1, [1.5] = 2 }')).toEqual({ 'a b': true, true: 1, '1.5': 2 })
    expect(value('{ "a", nil, "c" }')).toEqual({ '1': 'a', '3': 'c' })
    expect(value('{}')).toEqual({})
    expect(value('{ {}, { {} } }')).toEqual([{}, [{}]])
  })

  it('keeps keys like __proto__ as plain data', () => {
    const parsed = value('{ ["__proto__"] = { polluted = true } }') as Record<string, unknown>
    expect(Object.keys(parsed)).toEqual(['__proto__'])
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })
})

describe('parseSavedVariables: malformed input fails safely', () => {
  it('unterminated table', () => fails('A = { 1, 2', /unclosed table/))
  it('unterminated string', () => fails('A = "abc', /unfinished string/))
  it('line break inside a quoted string', () => fails('A = "a\nb"', /unfinished string/))
  it('unterminated long string', () => fails('A = [[abc', /unfinished long string/))
  it('a truncated write', () => fails('PepperDB = {\n["characters"] = {\n["Player-91-0A1B2C3D"] = {\n["na', /line 4/))
  it('missing =', () => fails('A 1', /expected "="/))
  it('missing separator', () => fails('A = { 1 2 }', /expected "," or "}"/))
  it('function calls are not literals', () => fails('A = print("x")', /only literals/))
  it('expressions are not literals', () => fails('A = 1 + 2', /expected a variable name|expected a name/))
  it('a keyword as a name', () => fails('local A = 1', /keyword/))
  it('nil and NaN keys', () => {
    fails('A = { [nil] = 1 }', /cannot be nil/)
    fails('A = { [{}] = 1 }', /strings, numbers or booleans/)
  })
  it('bad numbers', () => {
    fails('A = 12abc', /malformed number/)
    fails('A = 1e', /exponent/)
    fails('A = 0x', /hexadecimal/)
    fails('A = 1e999', /out of range/)
  })
  it('bad escapes', () => {
    fails(String.raw`A = "\q"`, /invalid escape/)
    fails(String.raw`A = "\300"`, /over 255/)
    fails(String.raw`A = "\xZZ"`, /\\x escape/)
  })
  it('binary garbage', () => fails(Uint8Array.from([0x00, 0xff, 0x13, 0x37])))
  it('deep nesting', () => fails('A = ' + '{'.repeat(500) + '}'.repeat(500), /nested deeper/))
  it('very deep nesting does not overflow the stack', () => {
    const result = parseSavedVariables('A = ' + '{'.repeat(100_000), { maxDepth: 1_000_000 })
    expect(result.ok).toBe(false)
  })
  it('oversized input', () => {
    expect(parseSavedVariables('A = 1', { maxBytes: 2 }).ok).toBe(false)
  })
  it('reports line and column', () => fails('A = 1\nB = ?', /line 2, column 5/))
})
