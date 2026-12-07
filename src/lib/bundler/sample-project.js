// A hand-written sample of what the project engine's AI will produce: a two-page
// portfolio with Tailwind classes, a filterable gallery and framer-motion. Used by the
// bundler spike page (ticket 01) to check the bundler in a real browser.
export const SAMPLE_PROJECT = {
  'src/App.jsx': `
import { Routes, Route, NavLink } from 'react-router-dom';
import Home from './pages/Home.jsx';
import Work from './pages/Work.jsx';

const link = ({ isActive }) => 'px-3 py-1 rounded-full ' + (isActive ? 'bg-stone-900 text-white' : 'hover:bg-stone-200');

export default function App() {
  return (
    <div className="min-h-screen bg-stone-50 text-stone-900 font-sans">
      <nav className="flex gap-2 p-6 text-sm">
        <NavLink to="/" end className={link}>Home</NavLink>
        <NavLink to="/work" className={link}>Work</NavLink>
      </nav>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/work" element={<Work />} />
      </Routes>
    </div>
  );
}
`,
  'src/pages/Home.jsx': `
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';

export default function Home() {
  return (
    <main className="px-6 py-24 max-w-3xl">
      <motion.h1
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="text-5xl md:text-7xl font-semibold tracking-tight"
      >
        Anna Berg, photographer
      </motion.h1>
      <p className="mt-6 text-lg text-stone-600">Portraits and architecture, Stockholm.</p>
      <Link to="/work" className="inline-block mt-10 px-6 py-3 bg-stone-900 text-white rounded-full">See work</Link>
    </main>
  );
}
`,
  'src/pages/Work.jsx': `
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { projects } from '../data/projects.js';

const TAGS = ['All', 'Portrait', 'Architecture'];

export default function Work() {
  const [tag, setTag] = useState('All');
  const shown = projects.filter((p) => tag === 'All' || p.tag === tag);
  return (
    <main className="px-6 py-12">
      <div className="flex gap-2 mb-8">
        {TAGS.map((t) => (
          <button key={t} onClick={() => setTag(t)}
            className={'px-4 py-2 rounded-full text-sm ' + (t === tag ? 'bg-stone-900 text-white' : 'bg-stone-200')}>
            {t}
          </button>
        ))}
      </div>
      <motion.div layout className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <AnimatePresence>
          {shown.map((p) => (
            <motion.figure key={p.title} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="aspect-[4/3] rounded-xl flex items-end p-4 text-white" style={{ background: p.color }}>
              <figcaption className="text-sm font-medium">{p.title}</figcaption>
            </motion.figure>
          ))}
        </AnimatePresence>
      </motion.div>
    </main>
  );
}
`,
  'src/data/projects.js': `
export const projects = [
  { title: 'Morning light', tag: 'Portrait', color: '#b45309' },
  { title: 'Concrete lines', tag: 'Architecture', color: '#334155' },
  { title: 'The cellist', tag: 'Portrait', color: '#7c2d12' },
  { title: 'Glass house', tag: 'Architecture', color: '#0f766e' },
  { title: 'Studio, north wall', tag: 'Portrait', color: '#57534e' },
  { title: 'Stair study', tag: 'Architecture', color: '#1e3a8a' },
];
`,
};
