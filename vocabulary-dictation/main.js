// 單字頁面：共用框架 + 單字內容模組
import { createStudio } from '../studio-shared/ui/studio-shell.js';
import { vocabularyContent } from './content/vocabulary.js';

createStudio({ content: vocabularyContent, root: document.getElementById('app') });
