const fs = require('fs');
const path = require('path');

// Small JSON collection store: atomic writes (temporary file + rename) and a
// serialized update queue so concurrent requests cannot lose writes.
class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.queue = Promise.resolve();
  }

  read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.error(`Could not read ${this.filePath}:`, error.message);
      }
      return [];
    }
  }

  write(items) {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const temporaryFile = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(temporaryFile, JSON.stringify(items, null, 2));
    fs.renameSync(temporaryFile, this.filePath);
  }

  update(mutator) {
    const run = this.queue.then(() => {
      const items = this.read();
      const result = mutator(items);
      this.write(items);
      return result;
    });

    this.queue = run.catch(() => {});
    return run;
  }
}

module.exports = { JsonStore };
