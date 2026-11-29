// 文章閱讀頁面：閱讀型共用框架 + 文章內容模組（不作答、沒有學習紀錄）
import { createReaderStudio } from '../studio-shared/ui/reader-shell.js';
import { articleContent } from './content/article.js';

createReaderStudio({ content: articleContent, root: document.getElementById('app') });
