import {
  escapeString,
  serializeKey,
  serializeNumber,
  synthesizeAst,
} from './serializer.helpers';
import type {
  AstArray,
  AstDocument,
  AstKey,
  AstNode,
  AstObject,
  AstProperty,
  AstString,
  AstValue,
  CommentToken,
  JhonValue,
  SerializeOptions,
  SerializePrettyOptions,
} from './types';

// ============================================================================
// Public entry points
// ============================================================================

export function serialize(value: JhonValue, options?: SerializeOptions): string {
  return serializeAstCompact(synthesizeAst(value), options);
}

export function serializePretty(
  value: JhonValue,
  options?: SerializePrettyOptions
): string {
  return serializeAstPretty(synthesizeAst(value), options);
}

export function serializeAstCompact(
  doc: AstDocument,
  options?: SerializeOptions
): string {
  const ctx: CompactCtx = { sortKeys: options?.sortKeys ?? false, out: '' };
  emitCompactDocument(doc, ctx);
  return ctx.out;
}

export function serializeAstPretty(
  doc: AstDocument,
  options?: SerializePrettyOptions
): string {
  const indent = options?.indent ?? '  ';
  const maxInlineWidth = options?.maxInlineWidth ?? 0;
  if (maxInlineWidth > 0) {
    const ctx: InlineCtx = {
      indent,
      sortKeys: options?.sortKeys ?? false,
      maxInlineWidth,
      out: '',
    };
    emitPrettyDocumentInline(doc, ctx);
    return ctx.out;
  }
  const ctx: PrettyCtx = {
    indent,
    sortKeys: options?.sortKeys ?? false,
    out: '',
  };
  emitPrettyDocument(doc, ctx);
  return ctx.out;
}

// ============================================================================
// Compact serializer
// ============================================================================

interface CompactCtx {
  sortKeys: boolean;
  out: string;
}

function emitCompactDocument(doc: AstDocument, ctx: CompactCtx): void {
  // Leading comments (on the document or the body node) → inline block
  // comments before the content.
  const leading = [...doc.leadingComments, ...doc.body.leadingComments];
  if (leading.length > 0) {
    emitCompactCommentList(leading, ctx);
    ctx.out += ' ';
  }
  emitCompactValue(doc.body, ctx, { isTopLevel: true, inArray: false });
  // Trailing doc comments → after content with separator.
  for (const c of doc.trailingComments) {
    ctx.out += ' ';
    emitCompactInlineComment(c, ctx);
  }
}

interface CompactPos {
  isTopLevel: boolean;
  inArray: boolean;
}

// In compact (single-line) form the parser attaches every comment between
// two items to the end of the previous item, and every comment between a key
// and its value to the key. Comments are emitted in exactly those positions
// so that formatting the output again is a no-op.

function emitCompactValue(
  node: AstValue | AstObject | AstArray,
  ctx: CompactCtx,
  pos: CompactPos
): void {
  switch (node.kind) {
    case 'object':
      emitCompactObject(node, ctx, pos);
      break;
    case 'array':
      emitCompactArray(node, ctx, pos);
      break;
    case 'string':
      emitCompactString(node, ctx);
      break;
    case 'number':
      ctx.out += serializeNumber(node.value);
      break;
    case 'boolean':
      ctx.out += node.value ? 'true' : 'false';
      break;
    case 'null':
      // Top-level null (the "Empty" form) emits nothing. Nested nulls emit
      // "null" text.
      if (!pos.isTopLevel) ctx.out += 'null';
      break;
  }

  // Trailing comments inline.
  for (const c of node.trailingComments) {
    ctx.out += ' ';
    emitCompactInlineComment(c, ctx);
  }
}

function emitCompactObject(
  obj: AstObject,
  ctx: CompactCtx,
  pos: CompactPos
): void {
  const props = sortedProps(obj.properties, ctx.sortKeys);
  const needsBraces = !pos.isTopLevel || pos.inArray;

  if (props.length === 0) {
    // Empty object: nothing at top level (bare form), `{}` when nested/in array.
    if (needsBraces) {
      ctx.out += '{';
      if (obj.innerComments.length > 0) {
        ctx.out += ' ';
        emitCompactCommentList(obj.innerComments, ctx);
        ctx.out += ' ';
      }
      ctx.out += '}';
    }
    return;
  }

  if (needsBraces) ctx.out += '{';

  emitCompactItems(ctx, props, (prop) => [
    ...prop.leadingComments,
    ...prop.key.leadingComments,
  ], (prop) => emitCompactProperty(prop, ctx));

  // Comments after the last property (EOF comments at top level).
  if (obj.innerComments.length > 0) {
    ctx.out += ' ';
    emitCompactCommentList(obj.innerComments, ctx);
  }

  if (needsBraces) ctx.out += '}';
}

/**
 * Emit comma-separated items. An item's leading comments go right before
 * the separating comma (i.e. they trail the previous item); the first item's
 * leading comments go before the item itself.
 */
function emitCompactItems<T>(
  ctx: CompactCtx,
  items: T[],
  leadingOf: (item: T) => CommentToken[],
  emitItem: (item: T) => void
): void {
  let first = true;
  for (const item of items) {
    const leading = leadingOf(item);
    if (first) {
      if (leading.length > 0) {
        emitCompactCommentList(leading, ctx);
        ctx.out += ' ';
      }
    } else {
      if (leading.length > 0) {
        ctx.out += ' ';
        emitCompactCommentList(leading, ctx);
      }
      ctx.out += ',';
    }
    first = false;
    emitItem(item);
  }
}

function emitCompactProperty(prop: AstProperty, ctx: CompactCtx): void {
  ctx.out += serializeKey(prop.key.value);
  // Comments between the key and `=`: trailing the key, or leading a value
  // that sits on its own line in the source.
  const afterKey = [...prop.key.trailingComments, ...prop.value.leadingComments];
  if (afterKey.length > 0) {
    ctx.out += ' ';
    emitCompactCommentList(afterKey, ctx);
    ctx.out += ' ';
  }
  ctx.out += '=';
  emitCompactValue(prop.value, ctx, { isTopLevel: false, inArray: false });
  for (const c of prop.trailingComments) {
    ctx.out += ' ';
    emitCompactInlineComment(c, ctx);
  }
}

/** Space-separated inline block comments. */
function emitCompactCommentList(comments: CommentToken[], ctx: CompactCtx): void {
  let first = true;
  for (const c of comments) {
    if (!first) ctx.out += ' ';
    first = false;
    emitCompactInlineComment(c, ctx);
  }
}

function emitCompactArray(arr: AstArray, ctx: CompactCtx, pos: CompactPos): void {
  if (arr.elements.length === 0) {
    // Top-level empty array → empty string (the "Empty" form), unless it holds
    // comments. Nested empty array → "[]".
    if (!pos.isTopLevel) ctx.out += '[';
    if (arr.innerComments.length > 0) {
      if (!pos.isTopLevel) ctx.out += ' ';
      emitCompactCommentList(arr.innerComments, ctx);
      if (!pos.isTopLevel) ctx.out += ' ';
    }
    if (!pos.isTopLevel) ctx.out += ']';
    return;
  }
  // Top-level non-empty array → bare (no surrounding []).
  if (!pos.isTopLevel) ctx.out += '[';

  emitCompactItems(
    ctx,
    arr.elements,
    (el) => el.leadingComments,
    (el) => emitCompactValue(el, ctx, { isTopLevel: false, inArray: true })
  );

  if (arr.innerComments.length > 0) {
    ctx.out += ' ';
    emitCompactCommentList(arr.innerComments, ctx);
  }
  if (!pos.isTopLevel) ctx.out += ']';
}

function emitCompactString(s: AstString, ctx: CompactCtx): void {
  if (s.rawKind === 'raw') {
    ctx.out += 'r' + '#'.repeat(s.rawHashCount ?? 0);
    ctx.out += '"' + s.value + '"';
    ctx.out += '#'.repeat(s.rawHashCount ?? 0);
    return;
  }
  ctx.out += '"' + escapeString(s.value) + '"';
}

function emitCompactInlineComment(c: CommentToken, ctx: CompactCtx): void {
  if (c.kind === 'line') {
    // Convert to block to preserve on a single line.
    const body = c.text.replace(/\*/g, '* /');
    ctx.out += `/*${body}*/`;
  } else {
    const body = c.text.replace(/\*\//g, '* /');
    ctx.out += `/*${body}*/`;
  }
}

// ============================================================================
// Pretty serializer (mirrors Rust's serialize_pretty_with_depth)
// ============================================================================

interface PrettyCtx {
  indent: string;
  sortKeys: boolean;
  out: string;
}

/** The slice of a serializer context the comment helpers need. */
type EmitCtx = { indent: string; out: string };

function indentStr(ctx: EmitCtx, depth: number): string {
  return ctx.indent.repeat(depth);
}

function emitPrettyDocument(doc: AstDocument, ctx: PrettyCtx): void {
  // File-leading comments may land on the document or on the body node
  // (e.g. before the first property of a top-level object).
  emitOwnLineComments([...doc.leadingComments, ...doc.body.leadingComments], ctx, '');

  const body = doc.body;
  switch (body.kind) {
    case 'object':
      emitPrettyTopObject(body, ctx);
      break;
    case 'array':
      // Top-level array: empty → nothing; non-empty → bare (no surrounding []).
      if (body.elements.length > 0 || body.innerComments.length > 0) {
        emitPrettyTopArray(body, ctx);
      }
      break;
    case 'null':
      // Top-level null (empty input) → emit nothing.
      break;
    default:
      // Top-level scalar: emit the scalar directly.
      emitPrettyValue(body, ctx, 0);
      break;
  }

  // Body trailing + doc trailing.
  emitOwnLineComments([...doc.body.trailingComments, ...doc.trailingComments], ctx, '');
}

/**
 * Emit a top-level implicit array (no surrounding []). Each element on its
 * own line at column 0; object literals keep braces since they are array
 * elements, not the implicit top-level form.
 */
function emitPrettyTopArray(arr: AstArray, ctx: PrettyCtx): void {
  for (const el of arr.elements) {
    emitOwnLineComments(el.leadingComments, ctx, '');
    if (ctx.out.length > 0) ctx.out += '\n';

    if (el.kind === 'object') {
      // Object element: braces required, body at indent 1, no leading indent.
      emitPrettyTopArrayObject(el, ctx);
    } else {
      emitPrettyValue(el, ctx, 0);
    }

    emitInlineTrailingComments(el.trailingComments, ctx);
  }

  emitOwnLineComments(arr.innerComments, ctx, '');
}

/** Helper for emitPrettyTopArray: emit an object element at column 0. */
function emitPrettyTopArrayObject(obj: AstObject, ctx: PrettyCtx): void {
  const props = sortedProps(obj.properties, ctx.sortKeys);
  const pad = indentStr(ctx, 1);

  if (props.length === 0) {
    ctx.out += '{}';
    return;
  }

  ctx.out += '{';
  for (const prop of props) {
    emitPropertyLine(prop, ctx, pad, (v) => emitPrettyValue(v, ctx, 1));
  }
  emitOwnLineComments(obj.innerComments, ctx, pad);
  ctx.out += '\n}';
}

/**
 * Emit a top-level object: keys at column 0, no surrounding braces (SPEC §2
 * "object without braces" form). Nested values still get braces via
 * emitPrettyObject/emitPrettyArray at depth ≥ 1.
 */
function emitPrettyTopObject(obj: AstObject, ctx: PrettyCtx): void {
  const props = sortedProps(obj.properties, ctx.sortKeys);

  if (props.length === 0) {
    return; // SPEC §2 "Empty" form
  }

  for (const prop of props) {
    emitPropertyLine(prop, ctx, '', (v) => emitPrettyValue(v, ctx, 0));
  }

  emitOwnLineComments(obj.innerComments, ctx, '');
}

function emitPrettyValue(
  node: AstValue | AstObject | AstArray,
  ctx: PrettyCtx,
  depth: number
): void {
  switch (node.kind) {
    case 'object':
      emitPrettyObject(node, ctx, depth);
      break;
    case 'array':
      emitPrettyArray(node, ctx, depth);
      break;
    case 'string':
      ctx.out += prettyString(node);
      break;
    case 'number':
      ctx.out += serializeNumber(node.value);
      break;
    case 'boolean':
      ctx.out += node.value ? 'true' : 'false';
      break;
    case 'null':
      ctx.out += 'null';
      break;
  }
}

function emitPrettyObject(
  obj: AstObject,
  ctx: PrettyCtx,
  depth: number
): void {
  const props = sortedProps(obj.properties, ctx.sortKeys);
  // Convention: depth = "this value's outer indent level". Keys land at
  // depth+1 indents, closing brace at depth indents — symmetric.
  const pad = indentStr(ctx, depth + 1);

  if (props.length === 0 && obj.innerComments.length === 0) {
    ctx.out += '{}';
    return;
  }

  ctx.out += '{';
  for (const prop of props) {
    emitPropertyLine(prop, ctx, pad, (v) => emitPrettyValue(v, ctx, depth + 1));
  }
  emitOwnLineComments(obj.innerComments, ctx, pad);
  ctx.out += '\n' + indentStr(ctx, depth) + '}';
}

function emitPrettyArray(arr: AstArray, ctx: PrettyCtx, depth: number): void {
  const pad = indentStr(ctx, depth + 1);

  if (arr.elements.length === 0 && arr.innerComments.length === 0) {
    ctx.out += '[]';
    return;
  }

  ctx.out += '[';
  for (const el of arr.elements) {
    emitOwnLineComments(el.leadingComments, ctx, pad);
    // emitPrettyValue emits inline (objects put `{` right after this indent
    // push, arrays put `[`, scalars just emit).
    ctx.out += '\n' + pad;
    emitPrettyValue(el, ctx, depth + 1);
    emitInlineTrailingComments(el.trailingComments, ctx);
  }
  emitOwnLineComments(arr.innerComments, ctx, pad);
  ctx.out += '\n' + indentStr(ctx, depth) + ']';
}

function sortedProps(props: AstProperty[], sortKeys: boolean): AstProperty[] {
  return sortKeys
    ? [...props].sort((a, b) => a.key.value.localeCompare(b.key.value))
    : props;
}

function prettyString(s: AstString): string {
  if (s.rawKind === 'raw') {
    return 'r' + '#'.repeat(s.rawHashCount ?? 0) + '"' + s.value + '"' + '#'.repeat(s.rawHashCount ?? 0);
  }
  return '"' + escapeString(s.value) + '"';
}

// ============================================================================
// Comment emission helpers (shared by the pretty and inline-pretty printers)
// ============================================================================

/**
 * Emit comments as own lines at `pad`. Each line is preceded by a newline
 * unless it starts the document.
 */
function emitOwnLineComments(
  comments: CommentToken[],
  ctx: EmitCtx,
  pad: string
): void {
  for (const c of comments) {
    if (ctx.out.length > 0) ctx.out += '\n';
    ctx.out += pad + prettyCommentLine(c);
  }
}

function emitInlineTrailingComments(
  comments: CommentToken[],
  ctx: EmitCtx
): void {
  for (const c of comments) {
    ctx.out += ' ' + prettyCommentLine(c);
  }
}

/**
 * Emit one `key = value` line at `pad`, including every comment attached to
 * the property. Leading comments (on the property, its key, or its value) go
 * on their own lines above; block comments trailing the key stay between the
 * key and `=`; everything else trails the value. A line comment after the key
 * is moved to the end of the line: inlining it before `=` would comment out
 * the value.
 */
function emitPropertyLine(
  prop: AstProperty,
  ctx: EmitCtx,
  pad: string,
  emitValue: (value: AstValue) => void
): void {
  const leading = [
    ...prop.leadingComments,
    ...prop.key.leadingComments,
    ...prop.value.leadingComments,
  ];
  emitOwnLineComments(leading, ctx, pad);
  if (ctx.out.length > 0) ctx.out += '\n';

  const deferredLine: CommentToken[] = [];
  ctx.out += pad + serializeKey(prop.key.value);
  for (const c of prop.key.trailingComments) {
    if (c.kind === 'line') deferredLine.push(c);
    else ctx.out += ' ' + prettyCommentLine(c);
  }
  ctx.out += ' = ';
  emitValue(prop.value);

  emitInlineTrailingComments(
    [...deferredLine, ...prop.value.trailingComments, ...prop.trailingComments],
    ctx
  );
}

function prettyCommentLine(c: CommentToken): string {
  if (c.kind === 'line') {
    return '//' + c.text;
  }
  return '/*' + c.text + '*/';
}

// ============================================================================
// Inline-aware pretty printer (`maxInlineWidth > 0` mode).
//
// Mirrors the Rust `render_pretty_inline` path: short containers render as
// `{ k = v, ... }` / `[ a, b, ... ]` on a single line; medium containers use
// a 3-line wrapper with joined children on one line; long containers expand
// one child per line. A container whose subtree holds any comment always
// expands one child per line, since a `//` comment cannot share a line with
// the code that follows it.
// ============================================================================

interface InlineCtx {
  indent: string;
  sortKeys: boolean;
  maxInlineWidth: number;
  out: string;
}

function emitPrettyDocumentInline(doc: AstDocument, ctx: InlineCtx): void {
  const body = doc.body;
  emitOwnLineComments([...doc.leadingComments, ...body.leadingComments], ctx, '');

  switch (body.kind) {
    case 'object':
      emitInlineTopObject(body, ctx);
      break;
    case 'array':
      if (body.elements.length > 0 || body.innerComments.length > 0) {
        emitInlineTopArray(body, ctx);
      }
      break;
    case 'null':
      // Top-level null → emit nothing.
      break;
    default:
      renderInlineValue(body, ctx, 0);
      break;
  }

  emitOwnLineComments([...body.trailingComments, ...doc.trailingComments], ctx, '');
}

/** Top-level object: keys at column 0, no surrounding braces. */
function emitInlineTopObject(obj: AstObject, ctx: InlineCtx): void {
  for (const prop of sortedProps(obj.properties, ctx.sortKeys)) {
    emitPropertyLine(prop, ctx, '', (v) => renderInlineValue(v, ctx, 0));
  }
  emitOwnLineComments(obj.innerComments, ctx, '');
}

/** Top-level bare array: each element at column 0, no surrounding `[]`. */
function emitInlineTopArray(arr: AstArray, ctx: InlineCtx): void {
  for (const el of arr.elements) {
    emitOwnLineComments(el.leadingComments, ctx, '');
    if (ctx.out.length > 0) ctx.out += '\n';
    renderInlineValue(el, ctx, 0);
    emitInlineTrailingComments(el.trailingComments, ctx);
  }
  emitOwnLineComments(arr.innerComments, ctx, '');
}

function renderInlineValue(node: AstValue, ctx: InlineCtx, depth: number): void {
  switch (node.kind) {
    case 'string':
      ctx.out += prettyString(node);
      return;
    case 'number':
      ctx.out += serializeNumber(node.value);
      return;
    case 'boolean':
      ctx.out += node.value ? 'true' : 'false';
      return;
    case 'null':
      ctx.out += 'null';
      return;
    case 'object': {
      const pad = ctx.indent.repeat(depth + 1);
      if (node.properties.length === 0 && node.innerComments.length === 0) {
        ctx.out += '{}';
        return;
      }
      if (!subtreeHasComments(node)) {
        const inline = inlineObject(node, ctx);
        if (inline.length <= ctx.maxInlineWidth) {
          ctx.out += inline;
          return;
        }
        const joined = joinedObjectChildren(node, ctx);
        if (joined.length > 0 && joined.length <= ctx.maxInlineWidth) {
          ctx.out += '{\n' + pad + joined + '\n' + ctx.indent.repeat(depth) + '}';
          return;
        }
      }
      // wrapper_multi
      ctx.out += '{';
      for (const prop of sortedProps(node.properties, ctx.sortKeys)) {
        emitPropertyLine(prop, ctx, pad, (v) => renderInlineValue(v, ctx, depth + 1));
      }
      emitOwnLineComments(node.innerComments, ctx, pad);
      ctx.out += '\n' + ctx.indent.repeat(depth) + '}';
      return;
    }
    case 'array': {
      const pad = ctx.indent.repeat(depth + 1);
      if (node.elements.length === 0 && node.innerComments.length === 0) {
        ctx.out += '[]';
        return;
      }
      if (!subtreeHasComments(node)) {
        const inline = inlineArray(node, ctx);
        if (inline.length <= ctx.maxInlineWidth) {
          ctx.out += inline;
          return;
        }
        const joined = joinedArrayChildren(node, ctx);
        if (joined.length > 0 && joined.length <= ctx.maxInlineWidth) {
          ctx.out += '[\n' + pad + joined + '\n' + ctx.indent.repeat(depth) + ']';
          return;
        }
      }
      // wrapper_multi
      ctx.out += '[';
      for (const el of node.elements) {
        emitOwnLineComments(el.leadingComments, ctx, pad);
        ctx.out += '\n' + pad;
        renderInlineValue(el, ctx, depth + 1);
        emitInlineTrailingComments(el.trailingComments, ctx);
      }
      emitOwnLineComments(node.innerComments, ctx, pad);
      ctx.out += '\n' + ctx.indent.repeat(depth) + ']';
      return;
    }
  }
}

/** True if the node, or anything inside it, carries a comment. */
function subtreeHasComments(node: AstValue | AstProperty | AstKey): boolean {
  if (node.leadingComments.length > 0 || node.trailingComments.length > 0) {
    return true;
  }
  switch (node.kind) {
    case 'object':
      return node.innerComments.length > 0 || node.properties.some(subtreeHasComments);
    case 'array':
      return node.innerComments.length > 0 || node.elements.some(subtreeHasComments);
    case 'property':
      return subtreeHasComments(node.key) || subtreeHasComments(node.value);
    default:
      return false;
  }
}

/** Single-line rendering of an object including outer braces. */
function inlineObject(obj: AstObject, ctx: InlineCtx): string {
  const props = sortedProps(obj.properties, ctx.sortKeys);
  let s = '{ ';
  let first = true;
  for (const prop of props) {
    if (!first) s += ', ';
    first = false;
    s += serializeKey(prop.key.value) + ' = ' + inlineValueStr(prop.value, ctx);
  }
  s += ' }';
  return s;
}

function inlineArray(arr: AstArray, ctx: InlineCtx): string {
  let s = '[ ';
  let first = true;
  for (const el of arr.elements) {
    if (!first) s += ', ';
    first = false;
    s += inlineValueStr(el, ctx);
  }
  s += ' ]';
  return s;
}

function inlineValueStr(node: AstValue, ctx: InlineCtx): string {
  switch (node.kind) {
    case 'string':
      return prettyString(node);
    case 'number':
      return serializeNumber(node.value);
    case 'boolean':
      return node.value ? 'true' : 'false';
    case 'null':
      return 'null';
    case 'object':
      return node.properties.length === 0 ? '{}' : inlineObject(node, ctx);
    case 'array':
      return node.elements.length === 0 ? '[]' : inlineArray(node, ctx);
  }
}

function joinedObjectChildren(obj: AstObject, ctx: InlineCtx): string {
  const props = sortedProps(obj.properties, ctx.sortKeys);
  let s = '';
  let first = true;
  for (const prop of props) {
    if (!first) s += ', ';
    first = false;
    s += serializeKey(prop.key.value) + ' = ' + inlineValueStr(prop.value, ctx);
  }
  return s;
}

function joinedArrayChildren(arr: AstArray, ctx: InlineCtx): string {
  let s = '';
  let first = true;
  for (const el of arr.elements) {
    if (!first) s += ', ';
    first = false;
    s += inlineValueStr(el, ctx);
  }
  return s;
}
