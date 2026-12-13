import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { Card } from '../../markup/cards';
import { PanelMessage } from '../../ui/ReviewPanel';

interface Api {
    handle: (message: PanelMessage) => Promise<boolean>;
    cards: () => Card[];
    marked: () => string | undefined;
}

const FIXTURES = path.join(__dirname, '../../../src/test/fixtures');
const SOURCE = fs.readFileSync(path.join(FIXTURES, 'sample.c'), 'utf8');
const REVIEW = fs.readFileSync(path.join(FIXTURES, 'sample.c.review'), 'utf8');

async function until(check: () => boolean): Promise<void> {
    for (let i = 0; i < 100; i++) {
        if (check()) {
            return;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.fail('condition not reached');
}

async function open(source: string, review?: string, extension = 'c') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'criticmark-'));
    const file = path.join(dir, `sample.${extension}`);
    const sidecar = `${file}.review`;
    fs.writeFileSync(file, source);
    if (review !== undefined) {
        fs.writeFileSync(sidecar, review);
    }
    const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
    const api = await vscode.extensions.getExtension('cuinixam.criticmark-review')!.activate() as Api;
    return { file, sidecar, editor, api };
}

// Answers the modal confirmation of a delete, which a test cannot click.
async function confirmed<T>(run: () => Promise<T>): Promise<T> {
    const window = vscode.window as { showWarningMessage: unknown };
    const original = window.showWarningMessage;
    window.showWarningMessage = async () => 'Delete';
    try {
        return await run();
    } finally {
        window.showWarningMessage = original;
    }
}

suite('Sidecar review', () => {
    test('shows the threads of a .c file on the source', async () => {
        const { api } = await open(SOURCE, REVIEW);
        await until(() => api.cards().length === 1);
        assert.deepStrictEqual([api.cards()[0].from, api.cards()[0].to], [0, 13]);
    });

    test('submitting a comment on an unsaved file saves it and writes the entry', async () => {
        const { api, editor, file, sidecar } = await open(SOURCE);
        await editor.edit(b => b.insert(new vscode.Position(1, 0), '// new\n'));
        editor.selection = new vscode.Selection(0, 0, 0, 6);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Why?' }), true);
        assert.ok(fs.readFileSync(file, 'utf8').includes('// new'));
        assert.match(fs.readFileSync(sidecar, 'utf8'), /^\{line="1" after="[0-9a-f]{8}"==static==\}\{author="[^"]*" date="[^"]*">>Why\?<<\}\n$/);
    });

    test('a comment on a blank line stays on that line', async () => {
        const { api, editor, sidecar } = await open(SOURCE);
        editor.selection = new vscode.Selection(1, 0, 1, 0);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Here' }), true);
        await until(() => api.cards().length === 1);
        const offset = SOURCE.indexOf('\n') + 1;
        assert.deepStrictEqual([api.cards()[0].from, api.cards()[0].to], [offset, offset]);
        assert.match(fs.readFileSync(sidecar, 'utf8'), /^\{line="2" before="[0-9a-f]+" after="[0-9a-f]+" author=/);
    });

    test('clicking a card puts its code at the top of the editor', async () => {
        const source = `${'// filler\n'.repeat(300)}int target;\n${'// filler\n'.repeat(300)}`;
        const { api, editor } = await open(source, '{line="301"==int target;==}{author="a" date="d">>c<<}\n');
        await until(() => api.cards().length === 1);
        await api.handle({ type: 'reveal', id: api.cards()[0].id });
        await new Promise(r => setTimeout(r, 1000));
        // VS Code keeps a few lines of context above the revealed code.
        assert.ok(Math.abs(editor.visibleRanges[0].start.line - 295) <= 2, `first visible line: ${editor.visibleRanges[0].start.line}`);
    });

    test('the mark follows the selected comment and stays when the cursor leaves', async () => {
        const review = '{line="1"==static int x;==}{author="a" date="d">>one<<}\n\n{line="3"==int first==}{author="a" date="d">>two<<}\n';
        const { api, editor } = await open(SOURCE, review);
        await until(() => api.cards().length === 2);
        await api.handle({ type: 'reveal', id: api.cards()[0].id });
        await until(() => api.marked() === api.cards()[0].id);
        editor.selection = new vscode.Selection(2, 2, 2, 2);
        await until(() => api.marked() === api.cards()[1].id);
        editor.selection = new vscode.Selection(1, 0, 1, 0);
        await new Promise(resolve => setTimeout(resolve, 200));
        assert.strictEqual(api.marked(), api.cards()[1].id);
    });

    test('a reply goes to the sidecar and leaves the source alone', async () => {
        const { api, file, sidecar } = await open(SOURCE, REVIEW);
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'reply', id: api.cards()[0].id, body: 'Answer' }), true);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
        assert.match(fs.readFileSync(sidecar, 'utf8'), /Why static\?<<\}\{author="[^"]*" date="[^"]*">>Answer<<\}\n$/);
    });

    test('accept changes the source and removes the last entry with its file', async () => {
        const { api, file, sidecar } = await open(SOURCE, '{line="1"~~static int x;~>int x;~~}\n');
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'accept', id: api.cards()[0].id }), true);
        assert.ok(fs.readFileSync(file, 'utf8').startsWith('int x;\n'));
        assert.strictEqual(fs.existsSync(sidecar), false);
    });

    test('reject removes the entry and leaves the source alone', async () => {
        const { api, file, sidecar } = await open(SOURCE, '{line="1"~~static int x;~>int x;~~}\n');
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'reject', id: api.cards()[0].id }), true);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
        assert.strictEqual(fs.existsSync(sidecar), false);
    });

    test('accept on repeated code with a stale line is refused', async () => {
        const review = '{line="6"~~return 0;~>return 1;~~}\n';
        const { api, file, sidecar } = await open(SOURCE, review);
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'accept', id: api.cards()[0].id }), false);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
        assert.strictEqual(fs.readFileSync(sidecar, 'utf8'), review);
    });

    test('an action on a card that changed on disk is refused', async () => {
        const { api, sidecar } = await open(SOURCE, REVIEW);
        await until(() => api.cards().length === 1);
        const { id } = api.cards()[0];
        const other = '{line="3"==int first==}{author="Agent" date="2026-11-08">>Replaced<<}\n';
        fs.writeFileSync(sidecar, other);
        assert.strictEqual(await api.handle({ type: 'resolve', id, resolved: true }), false);
        assert.strictEqual(fs.readFileSync(sidecar, 'utf8'), other);
    });

    test('an agent write during an accept keeps its entry and removes the accepted one', async () => {
        const accepted = '{line="1"~~static int x;~>int x;~~}\n';
        const { api, file, sidecar } = await open(SOURCE, accepted);
        await until(() => api.cards().length === 1);
        const added = '{line="3"==int first==}{author="Agent" date="2026-11-08">>New<<}\n\n';
        const listener = vscode.workspace.onWillSaveTextDocument(() => fs.writeFileSync(sidecar, added + accepted));
        try {
            assert.strictEqual(await api.handle({ type: 'accept', id: api.cards()[0].id }), true);
        } finally {
            listener.dispose();
        }
        assert.ok(fs.readFileSync(file, 'utf8').startsWith('int x;\n'));
        assert.strictEqual(fs.readFileSync(sidecar, 'utf8').trim(), added.trim());
    });

    test('a comment is not written when the source cannot be saved', async () => {
        const { api, editor, file, sidecar } = await open(SOURCE);
        await editor.edit(b => b.insert(new vscode.Position(1, 0), '// new\n'));
        fs.chmodSync(file, 0o444);
        editor.selection = new vscode.Selection(0, 0, 0, 6);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Why?' }), false);
        assert.strictEqual(fs.existsSync(sidecar), false);
    });

    test('an agent edit keeping the anchor makes an older card stale', async () => {
        const { api, sidecar } = await open(SOURCE, REVIEW);
        await until(() => api.cards().length === 1);
        const { id } = api.cards()[0];
        const other = REVIEW.replace('Why static?', 'Edited by the agent');
        fs.writeFileSync(sidecar, other);
        assert.strictEqual(await api.handle({ type: 'resolve', id, resolved: true }), false);
        assert.strictEqual(fs.readFileSync(sidecar, 'utf8'), other);
    });

    test('an agent write to a sidecar in the workspace shows up without a reload', async () => {
        const dir = fs.mkdtempSync(path.join(FIXTURES, 'tmp-'));
        try {
            const file = path.join(dir, 'watched.c');
            fs.writeFileSync(file, SOURCE);
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
            const api = await vscode.extensions.getExtension('cuinixam.criticmark-review')!.activate() as Api;
            await until(() => api.cards().length === 0);
            fs.writeFileSync(`${file}.review`, REVIEW);
            await until(() => api.cards().length === 1);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    // A window opened with `code -n <file>` has no workspace folder around the file.
    test('an agent write and delete of a sidecar outside the workspace show up without a reload', async function () {
        // three `until` waits of 5 s exceed the default mocha timeout.
        this.timeout(20000);
        const { sidecar, api } = await open(SOURCE);
        try {
            await until(() => api.cards().length === 0);
            // a watcher outside the workspace reports nothing for about a second after it is created.
            await new Promise(resolve => setTimeout(resolve, 1500));
            fs.writeFileSync(sidecar, REVIEW);
            await until(() => api.cards().length === 1);
            fs.rmSync(sidecar);
            await until(() => api.cards().length === 0);
        } finally {
            fs.rmSync(path.dirname(sidecar), { recursive: true, force: true });
        }
    });

    // The watcher reports `/c:/...`, an editor opened with `C:` has `/C:/...`.
    test('an agent write to the sidecar of a file opened with an uppercase drive letter shows up', async function () {
        if (process.platform !== 'win32') {
            this.skip();
        }
        // two `until` waits of 5 s exceed the default mocha timeout.
        this.timeout(20000);
        const dir = fs.mkdtempSync(path.join(FIXTURES, 'tmp-'));
        try {
            const file = path.join(dir, 'upper.c');
            fs.writeFileSync(file, SOURCE);
            fs.writeFileSync(`${file}.review`, REVIEW);
            await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file.replace(/^[a-z]:/, d => d.toUpperCase())));
            const api = await vscode.extensions.getExtension('cuinixam.criticmark-review')!.activate() as Api;
            await until(() => api.cards().length === 1);
            fs.writeFileSync(`${file}.review`, REVIEW.replace(/<<\}\n$/, '<<}{author="Claude" date="2026-12-10">>Because.<<}\n'));
            await until(() => api.cards()[0]?.raw.includes('Because.'));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('an agent write to the sidecar of a file that is not open changes nothing', async () => {
        const dir = fs.mkdtempSync(path.join(FIXTURES, 'tmp-'));
        try {
            const file = path.join(dir, 'open.c');
            fs.writeFileSync(file, SOURCE);
            fs.writeFileSync(`${file}.review`, REVIEW);
            await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(file));
            const api = await vscode.extensions.getExtension('cuinixam.criticmark-review')!.activate() as Api;
            await until(() => api.cards().length === 1);
            const before = JSON.stringify(api.cards());
            const closed = path.join(dir, 'closed.c');
            fs.writeFileSync(closed, SOURCE);
            fs.writeFileSync(`${closed}.review`, REVIEW.replace('Why static?', 'Something else.'));
            await new Promise(resolve => setTimeout(resolve, 500));
            assert.strictEqual(JSON.stringify(api.cards()), before);
            assert.ok(!vscode.workspace.textDocuments.some(d => d.uri.fsPath.toLowerCase().endsWith('closed.c')));
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    });

    test('an empty extension list limits the review to markdown', async () => {
        const config = vscode.workspace.getConfiguration('criticmarkReview');
        await config.update('sidecarExtensions', [], vscode.ConfigurationTarget.Global);
        try {
            const { api } = await open(SOURCE, REVIEW);
            await until(() => api.cards().length === 0);
            await new Promise(resolve => setTimeout(resolve, 300));
            assert.strictEqual(api.cards().length, 0);
        } finally {
            await config.update('sidecarExtensions', undefined, vscode.ConfigurationTarget.Global);
        }
    });
});

// Markdown without inline marks takes the same sidecar as a .c file.
suite('Sidecar review of a markdown file', () => {
    test('shows the threads on the source', async () => {
        const { api } = await open(SOURCE, REVIEW, 'md');
        await until(() => api.cards().length === 1);
        assert.deepStrictEqual([api.cards()[0].from, api.cards()[0].to], [0, 13]);
    });

    test('a new comment goes to the sidecar and leaves the markdown alone', async () => {
        const { api, editor, file, sidecar } = await open(SOURCE, undefined, 'md');
        editor.selection = new vscode.Selection(0, 0, 0, 6);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Why?' }), true);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
        assert.match(fs.readFileSync(sidecar, 'utf8'), /^\{line="1" after="[0-9a-f]{8}"==static==\}\{author="[^"]*" date="[^"]*">>Why\?<<\}\n$/);
    });

    test('reply, resolve and delete change only the sidecar', async () => {
        const { api, file, sidecar } = await open(SOURCE, REVIEW, 'md');
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'reply', id: api.cards()[0].id, body: 'Answer' }), true);
        await until(() => api.cards()[0].comments.length === 2);
        assert.strictEqual(await api.handle({ type: 'resolve', id: api.cards()[0].id, resolved: true }), true);
        assert.match(fs.readFileSync(sidecar, 'utf8'), /status="resolved">>Why static\?<<\}\{author="[^"]*" date="[^"]*">>Answer<<\}\n$/);
        assert.strictEqual(await confirmed(() => api.handle({ type: 'delete', id: api.cards()[0].id })), true);
        assert.strictEqual(fs.existsSync(sidecar), false);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
    });

    test('accept changes the markdown and removes the entry', async () => {
        const { api, file, sidecar } = await open(SOURCE, '{line="1"~~static int x;~>int x;~~}\n', 'md');
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'accept', id: api.cards()[0].id }), true);
        assert.ok(fs.readFileSync(file, 'utf8').startsWith('int x;\n'));
        assert.strictEqual(fs.existsSync(sidecar), false);
    });

    test('reject removes the entry and leaves the markdown alone', async () => {
        const { api, file, sidecar } = await open(SOURCE, '{line="1"~~static int x;~>int x;~~}\n', 'md');
        await until(() => api.cards().length === 1);
        assert.strictEqual(await api.handle({ type: 'reject', id: api.cards()[0].id }), true);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), SOURCE);
        assert.strictEqual(fs.existsSync(sidecar), false);
    });
});

suite('Markdown with inline marks', () => {
    const INLINE = '# Notes\n\nThis is {==odd==}{author="Max" date="2026-11-02">>Why?<<}\n\nPlain line.\n';

    test('shows its inline threads, and a new comment goes inline', async () => {
        const { api, editor, file, sidecar } = await open(INLINE, undefined, 'md');
        await until(() => api.cards().length === 1);
        editor.selection = new vscode.Selection(4, 0, 4, 5);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Hm' }), true);
        assert.match(fs.readFileSync(file, 'utf8'), /\{==Plain==\}\{author="[^"]*" date="[^"]*">>Hm<<\} line\./);
        assert.strictEqual(fs.existsSync(sidecar), false);
    });

    test('with a sidecar, its threads show and the inline marks are plain text', async () => {
        const { api } = await open(INLINE, '{line="5"==Plain==}{author="Max" date="2026-11-02">>Hm<<}\n', 'md');
        await until(() => api.cards().length === 1 && api.cards()[0].anchor.includes('Plain'));
    });

    test('once its last mark is gone, the next comment starts a sidecar', async () => {
        const { api, editor, file, sidecar } = await open(INLINE, undefined, 'md');
        await until(() => api.cards().length === 1);
        const clean = '# Notes\n\nThis is odd\n\nPlain line.\n';
        await editor.edit(b => b.replace(new vscode.Range(0, 0, editor.document.lineCount, 0), clean));
        await editor.document.save();
        await until(() => api.cards().length === 0);
        editor.selection = new vscode.Selection(4, 0, 4, 5);
        await vscode.commands.executeCommand('criticmarkReview.addComment');
        assert.strictEqual(await api.handle({ type: 'submitDraft', body: 'Hm' }), true);
        assert.strictEqual(fs.readFileSync(file, 'utf8'), clean);
        assert.match(fs.readFileSync(sidecar, 'utf8'), /^\{line="5" before="[0-9a-f]{8}"==Plain==\}\{author="[^"]*" date="[^"]*">>Hm<<\}\n$/);
    });
});
