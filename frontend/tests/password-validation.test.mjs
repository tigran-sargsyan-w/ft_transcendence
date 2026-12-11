import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { passwordValidationError } from "../src/features/auth/password-validation.ts";

for (const [length, expected] of [
  [7, "Password must be at least 8 characters."],
  [8, null],
  [128, null],
  [129, "Password must be at most 128 characters."],
  [140, "Password must be at most 128 characters."],
]) {
  test(`password validation at length ${length}`, () => {
    assert.equal(passwordValidationError("a".repeat(length)), expected);
  });
}

test("password validation does not trim whitespace", () => {
  assert.equal(passwordValidationError(" " + "a".repeat(7)), null);
  assert.equal(passwordValidationError("a".repeat(128) + " "),
    "Password must be at most 128 characters.");
});

// Static regression guard: the native password field must not truncate pasted
// input before the shared submit-time validation can see the full value.
// Actual browser paste and submission are covered by live acceptance.
for (const component of ["RegisterCard", "LoginCard"]) {
  test(`${component} does not impose a native password maxlength`, () => {
    const filename = `../src/features/auth/components/${component}.tsx`;
    const source = ts.createSourceFile(
      filename, readFileSync(new URL(filename, import.meta.url), "utf8"),
      ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX,
    );
    const inputs = [];
    function visit(node) {
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === "Input") {
        const attrs = node.attributes.properties.filter(ts.isJsxAttribute);
        const id = attrs.find(attr => attr.name.getText(source) === "id");
        if (id?.initializer && ts.isStringLiteral(id.initializer) && id.initializer.text === "password") {
          inputs.push(attrs);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(inputs.length, 1);
    const attrs = inputs[0];
    assert.equal(attrs.some(attr => attr.name.getText(source).toLowerCase() === "maxlength"), false);
    assert.equal(attrs.find(attr => attr.name.getText(source) === "value")?.initializer?.getText(source), "{password}");
    const change = attrs.find(attr => attr.name.getText(source) === "onChange");
    assert.ok(change?.initializer && ts.isJsxExpression(change.initializer));
    const handler = change.initializer.expression;
    assert.ok(handler && ts.isArrowFunction(handler) && ts.isCallExpression(handler.body));
    assert.equal(handler.body.expression.getText(source), "setPassword");
    assert.equal(handler.body.arguments.length, 1);
    assert.equal(handler.body.arguments[0].getText(source), "event.target.value");
  });
}
