import { describe, it, expect, beforeAll } from 'vitest';
import { JSDOM, VirtualConsole } from 'jsdom';
import { createNodeBundler } from './node.js';

// A small two-page project, as the AI would write it: only files under src/.
const project = {
  'src/App.jsx': `
    import { Routes, Route, Link } from 'react-router-dom';
    import Home from './pages/Home.jsx';
    import Work from './pages/Work.jsx';
    export default function App() {
      return (
        <div>
          <nav><Link to="/">Home</Link> <Link to="/work">Work</Link></nav>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/work" element={<Work />} />
          </Routes>
        </div>
      );
    }
  `,
  'src/pages/Home.jsx': `
    export default function Home() {
      return <h1 className="text-4xl">Anna Berg, photographer</h1>;
    }
  `,
  'src/pages/Work.jsx': `
    import { motion } from 'framer-motion';
    export default function Work() {
      return <motion.h1 initial={{ opacity: 1 }}>Selected work</motion.h1>;
    }
  `,
};

// Load the bundled document in a DOM, run its scripts, and return the text of #root
// plus any uncaught script errors.
async function render(html, hash = '') {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => {
    // jsdom's CSS parser cannot read Tailwind v4 output; browsers can.
    if (!/Could not parse CSS stylesheet/.test(e.message)) errors.push(e.message);
  });
  const dom = new JSDOM(html, {
    virtualConsole,
    runScripts: 'dangerously',
    url: `https://preview.local/${hash}`,
    pretendToBeVisual: true,
    // jsdom lacks the User Timing API that the libraries call; browsers have it.
    beforeParse(window) {
      window.performance.mark ??= () => {};
      window.performance.measure ??= () => {};
      window.performance.clearMarks ??= () => {};
      window.performance.clearMeasures ??= () => {};
    },
  });
  // Give React a tick to mount.
  await new Promise((r) => setTimeout(r, 50));
  const text = dom.window.document.getElementById('root')?.textContent ?? '';
  dom.window.close();
  return { text, errors };
}

let bundler;
beforeAll(async () => {
  bundler = await createNodeBundler();
}, 30_000);

describe('bundle', () => {
  it('turns a multi-page project into one HTML document that renders the home page', async () => {
    const result = await bundler.bundle(project);
    expect(result.errors).toBeUndefined();
    expect(result.html).toMatch(/^<!DOCTYPE html>/i);
    const page = await render(result.html);
    expect(page.errors).toEqual([]);
    expect(page.text).toContain('Anna Berg, photographer');
  });

  it('renders each page at its hash route', async () => {
    const { html } = await bundler.bundle(project);
    const page = await render(html, '#/work');
    expect(page.errors).toEqual([]);
    expect(page.text).toContain('Selected work');
    expect(page.text).not.toContain('Anna Berg, photographer');
  });

  it('reports a syntax error with the file it is in', async () => {
    const result = await bundler.bundle({
      ...project,
      'src/pages/Work.jsx': 'export default function Work() { return <h1>Unclosed; }',
    });
    expect(result.html).toBeUndefined();
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0].file).toBe('src/pages/Work.jsx');
    expect(result.errors[0].line).toBe(1);
  });

  it('rejects an import outside the whitelist, naming the file and the library', async () => {
    const result = await bundler.bundle({
      ...project,
      'src/pages/Home.jsx': `
        import { Camera } from 'lucide-react';
        export default function Home() { return <Camera />; }
      `,
    });
    expect(result.html).toBeUndefined();
    expect(result.errors[0].file).toBe('src/pages/Home.jsx');
    expect(result.errors[0].message).toContain('lucide-react');
  });

  it('posts uncaught runtime errors to the parent page', async () => {
    const { html } = await bundler.bundle({
      ...project,
      'src/pages/Home.jsx': `
        export default function Home() { throw new Error('Home exploded'); }
      `,
    });
    const messages = [];
    const dom = new JSDOM(html, {
      virtualConsole: new VirtualConsole(),
      runScripts: 'dangerously',
      url: 'https://preview.local/',
      pretendToBeVisual: true,
      beforeParse(window) {
        window.performance.mark ??= () => {};
        window.performance.measure ??= () => {};
        // In jsdom the document is its own parent; collect what it posts.
        window.addEventListener('message', (e) => messages.push(e.data));
      },
    });
    await new Promise((r) => setTimeout(r, 100));
    dom.window.close();
    const runtime = messages.filter((m) => m?.type === 'siteforge:runtime-error');
    expect(runtime.length).toBeGreaterThan(0);
    expect(runtime.map((m) => m.message).join(' ')).toContain('Home exploded');
  });

  it('reports an import of a project file that does not exist', async () => {
    const result = await bundler.bundle({
      ...project,
      'src/App.jsx': `
        import Missing from './pages/Missing.jsx';
        export default function App() { return <Missing />; }
      `,
    });
    expect(result.html).toBeUndefined();
    expect(result.errors[0].file).toBe('src/App.jsx');
    expect(result.errors[0].message).toContain('./pages/Missing.jsx');
  });

  // Tailwind v4 puts its utilities in cascade layers, and unlayered CSS beats every layer.
  // A project's own reset (* { margin: 0; padding: 0 }) must not cancel mx-auto, px-4 and
  // the like, so project CSS goes in the base layer; @import must stay first to load.
  it("keeps the project's CSS below Tailwind's utilities and its font imports first", async () => {
    const css = `@import url('https://fonts.googleapis.com/css2?family=Syne:wght@800&family=Inter:wght@400;500&display=swap');
* { margin: 0; padding: 0; }
body { color: #ede9f6; }`;
    const { html } = await bundler.bundle({
      ...project,
      'src/index.css': css,
      'src/App.jsx': `import './index.css';
${project['src/App.jsx']}`,
    });
    const style = html.match(/<style>([\s\S]*?)<\/style>/)[1].trim();
    expect(style.startsWith("@import url('https://fonts.googleapis.com/css2?family=Syne:wght@800&family=Inter:wght@400;500&display=swap');")).toBe(true);
    const layer = style.slice(style.indexOf('@layer base {'));
    expect(style.indexOf('@layer base {')).toBeGreaterThan(0);
    expect(layer).toContain('* { margin: 0; padding: 0; }');
    expect(layer).toContain('body { color: #ede9f6; }');
    expect(layer).not.toContain('@import');
  });
});
