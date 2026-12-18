import { enhanceCustomSelects } from './custom-select.js';

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => enhanceCustomSelects(document), { once: true });
} else {
  enhanceCustomSelects(document);
}
