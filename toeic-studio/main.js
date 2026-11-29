// 多益聽力頁面：作答型共用框架 + 多益內容模組（Part 1～4 分區、各自一份學習紀錄）
import { createStudio } from '../studio-shared/ui/studio-shell.js';
import { toeicContent } from './content/toeic.js';

createStudio({ content: toeicContent, root: document.getElementById('app') });
