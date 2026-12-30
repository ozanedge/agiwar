import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
// Local D1 adapter. Production is provisioned with the same SQL by Sites.
export function database() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('drizzle/0000_games.sql','utf8'));
  return {
    prepare(query) {
      const stmt=db.prepare(query);
      return {bind(...args) {
        return ()=>stmt.all(Object.fromEntries(args.map((value,i)=>[String(i+1),value])));
      }};
    },
    async batch(ops) {
      db.exec('BEGIN');
      try {
        const out=ops.map(op=>({results:op()}));
        db.exec('COMMIT');
        return out;
      } catch (e) {db.exec('ROLLBACK'); throw e;}
    }
  };
}
