import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'

import ts from 'typescript'
import { parser } from 'typescript-eslint'
import { AST, parseForESLint } from 'vue-eslint-parser'

import { gameI18n, gameLocales } from '../src/shared/lib/i18n'

const root = resolve(import.meta.dirname, '../../..')
const composer = gameI18n.global
const failures: string[] = []
const textAttributes = new Set([
    'alt',
    'aria-description',
    'aria-label',
    'label',
    'placeholder',
    'title',
])
const unitSymbols = new Set(['EN', 'HP', 'MP', 'XP', 'Ratata'])

function files(directory: string, extension: RegExp): string[] {
    const base = join(root, directory)
    return readdirSync(base, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && extension.test(entry.name))
        .map((entry) => join(entry.parentPath, entry.name))
        .sort()
}

function report(file: string, line: number, message: string): void {
    failures.push(`${relative(root, file)}:${line} ${message}`)
}

function prose(text: string): boolean {
    const value = text.trim()
    return /\p{L}{2}/u.test(value) && !unitSymbols.has(value)
}

function checkKey(file: string, line: number, key: string): void {
    if (gameLocales.some((locale) => !composer.te(key, locale))) {
        report(file, line, `Missing translation for ${key}`)
    }
}

function catalogKey(key: string): boolean {
    return /^(?:authored|game)\.[\w.-]+$/u.test(key)
}

function templateValues(expression: AST.ESLintExpression): string[] {
    switch (expression.type) {
        case 'Literal':
            return typeof expression.value === 'string' ? [expression.value] : []
        case 'ConditionalExpression':
            return [
                ...templateValues(expression.consequent),
                ...templateValues(expression.alternate),
            ]
        case 'LogicalExpression':
            return templateValues(expression.right)
        case 'TemplateLiteral':
            return [expression.quasis.map((part) => part.value.cooked).join(' ')]
        default:
            return []
    }
}

function displayExpression(node: AST.VExpressionContainer): boolean {
    const parent = node.parent
    if (parent.type === 'VElement') return true
    if (parent.type !== 'VAttribute' || !parent.directive || parent.key.name.name !== 'bind')
        return false
    const argument = parent.key.argument
    return argument?.type === 'VIdentifier' && textAttributes.has(argument.name)
}

function templateText(node: AST.Node): string[] {
    switch (node.type) {
        case 'VText':
            return [node.value]
        case 'VAttribute':
            return !node.directive && textAttributes.has(node.key.name) && node.value
                ? [node.value.value]
                : []
        case 'VExpressionContainer':
            return node.expression && displayExpression(node)
                ? templateValues(node.expression as AST.ESLintExpression)
                : []
        default:
            return []
    }
}

function checkVue(file: string): void {
    const { ast } = parseForESLint(readFileSync(file, 'utf8'), {
        filePath: file,
        parser,
        sourceType: 'module',
    })
    if (!ast.templateBody) return
    AST.traverseNodes(ast.templateBody, {
        enterNode(node) {
            for (const value of templateText(node).filter(prose)) {
                report(
                    file,
                    node.loc.start.line,
                    `Localize Vue text ${JSON.stringify(value.trim())}`
                )
            }
        },
        leaveNode() {},
    })
}

type TextNode = ts.StringLiteralLike | ts.TemplateExpression

function textNode(node: ts.Node | undefined): node is TextNode {
    return node !== undefined && (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node))
}

function literalText(node: ts.Node | undefined): string | undefined {
    if (!textNode(node)) return undefined
    return ts.isTemplateExpression(node)
        ? [node.head.text, ...node.templateSpans.map((part) => part.literal.text)].join(' ')
        : node.text
}

function calledName(node: ts.Expression): string | undefined {
    if (ts.isIdentifier(node)) return node.text
    return ts.isPropertyAccessExpression(node) ? node.name.text : undefined
}

function objectValue(node: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
    const property = node.properties.find(
        (entry): entry is ts.PropertyAssignment =>
            ts.isPropertyAssignment(entry) && entry.name.getText() === name
    )
    return property?.initializer
}

function checkTypeScript(file: string): void {
    const source = ts.createSourceFile(
        file,
        readFileSync(file, 'utf8'),
        ts.ScriptTarget.Latest,
        true
    )
    const lineOf = (node: ts.Node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1
    function checkText(node: ts.Node | undefined): void {
        if (!textNode(node)) return
        const value = literalText(node) ?? ''
        if (prose(value))
            report(file, lineOf(node), `Localize player-facing text ${JSON.stringify(value)}`)
    }
    function checkCall(node: ts.CallExpression): void {
        const name = calledName(node.expression)
        const first = literalText(node.arguments[0])
        if (name === 'tGame' && first && catalogKey(first)) checkKey(file, lineOf(node), first)
        if (
            (name === 'authoredMessage' || name === 'authoredPhrase') &&
            first &&
            catalogKey(`authored.${first}`)
        ) {
            checkKey(file, lineOf(node), `authored.${first}`)
        }
        if (name === 'fillText' || name === 'strokeText') checkText(node.arguments[0])
        if (name === 'setNotice' && node.arguments[2] === undefined) checkText(node.arguments[1])
    }
    function checkObject(node: ts.ObjectLiteralExpression): void {
        const key = literalText(objectValue(node, 'key'))
        if (key && catalogKey(key)) checkKey(file, lineOf(node), key)
        if (
            literalText(objectValue(node, 'kind')) === 'notice' &&
            !objectValue(node, 'textMessage')
        ) {
            checkText(objectValue(node, 'text'))
        }
        if (ts.isNewExpression(node.parent) && calledName(node.parent.expression) === 'Label') {
            checkText(objectValue(node, 'text'))
        }
    }
    function visit(node: ts.Node): void {
        if (ts.isCallExpression(node)) checkCall(node)
        if (ts.isObjectLiteralExpression(node)) checkObject(node)
        if (
            ts.isBinaryExpression(node) &&
            node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
            ts.isPropertyAccessExpression(node.left) &&
            ['innerText', 'textContent'].includes(node.left.name.text)
        ) {
            checkText(node.right)
        }
        ts.forEachChild(node, visit)
    }
    visit(source)
}

function checkMapKeys(file: string): void {
    const map = JSON.parse(readFileSync(file, 'utf8')) as {
        layers?: Array<{ objects?: Array<{ properties?: Array<{ name: string; value: string }> }> }>
    }
    for (const layer of map.layers ?? []) {
        for (const object of layer.objects ?? []) {
            for (const property of object.properties ?? []) {
                if (property.name === 'nameMessageKey' || property.name === 'textMessageKey') {
                    checkKey(file, 1, property.value)
                }
            }
        }
    }
}

const fixture =
    /(?:\.(?:test|stories)\.ts$|(?:Fixture|Story|TestControlPanel)\.vue$|\/(?:stories|testing)\/)/u
for (const file of files('apps/frontend/src', /\.(?:ts|vue)$/u)) {
    if (fixture.test(relative(root, file).split(sep).join('/'))) continue
    if (file.endsWith('.vue')) checkVue(file)
    else checkTypeScript(file)
}
for (const file of files('apps/backend/src/game', /\.ts$/u)) checkTypeScript(file)
for (const file of files('contracts/src', /\.ts$/u)) checkTypeScript(file)
for (const file of files('apps/frontend/public/game/map', /^map.*\.json$/u)) checkMapKeys(file)

if (failures.length > 0) {
    console.error(failures.join('\n'))
    process.exitCode = 1
} else {
    console.info('Game text references and presentation checks passed.')
}
