// 單字聽寫頁面：自己的框架（沒有學習策略）+ 單字檔解析
import { createDictationStudio } from './ui/dictation-shell.js';
import { dictationContent } from './content/vocabulary.js';

createDictationStudio({ content: dictationContent, root: document.getElementById('app') });
