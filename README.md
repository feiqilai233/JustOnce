<div align="center">
<img src="docs/logo.svg" width="84" alt="JustOnce">
<h1>一遍就好 · JustOnce</h1>
<p><strong>重复的事情，做一遍就好。</strong></p>
<p>网页版 v1.3.0　·　本机版 v1.1.0</p>
</div>

把空白表格和相关资料放进同一个页面，逐项核对匹配结果，再下载填好的副本。适合整理活动报名、会议通知、物资清单和综测材料。

![会议通知、领用清单和两页证明的实际操作演示](docs/demo.gif)

## 网站与批量处理

将 docs 目录完整部署为静态网站后，访问者可以直接在现代浏览器中使用全部四个入口。网站资源约 58 MB，按功能加载。网页预览采用近似排版，请核对导出的 Word。扫描件识别结果需人工复核。

- 通用填表可按文件夹导入 PDF 等资料，单批 200 份，单份 10 MB，累计 100 万字。每条生成一份时最多 100 份，受模板大小与审核区容量限制。
- 综测队列可添加 200 份证明，输入姓名自动翻页、放大并圈出首个匹配。扫描件使用 RapidOCR，Tesseract 用于辅助识别与读取页首。请逐份核对后下载。刷新会清空队列。

## Windows 本机版安装（可选）

1. 安装 [Python](https://www.python.org/downloads/windows/) 3.11 或更高版本，确保能运行 `py -3` 或 `python`。本地测试使用 Windows x64 和 Python 3.14。
2. 点击 GitHub 的 **Code → Download ZIP**，将压缩包完整解压到可写目录。
3. 双击 **启动.bat**。首次缺少依赖时会在项目内建立虚拟环境并联网安装。保留命令窗口，浏览器会打开 [本地工作台](http://127.0.0.1:8767/)。
4. 点击 **会议通知 · Word**，检查主持人是否为“示例甲”。修改一项内容，核对后下载，再用 Word 或 WPS 打开。用完按 Ctrl+C 停止服务。

也可以在 [examples](examples/) 里取出模板和资料。把 template.docx 与 docx.txt 配对使用，或把 template.xlsx 与 xlsx.txt 配对使用。请保留示例原件。

## 四个入口

| 入口 | 交给它的材料 | 下载前要检查 |
| --- | --- | --- |
| 通用填表 | 可编辑的 DOCX、XLSX 空表和文字、表格或图片资料 | 字段、空值、明细行数。支持每条生成一份 |
| 组队报名 | 报名表和成员名单 | 队员顺序、学号、联系方式 |
| 生成文书 | 名单、活动信息或发票文本 | 自动说明、排名、落款和分页。手改说明后可恢复自动生成 |
| 综测整理 | PDF 或 PNG、JPEG 和本人姓名 | 核对活动日期、标题及红圈，漏识别时手动框选，导出 PDF 副本 |

程序使用规则匹配，无法保证识别所有版式。旧版 DOC、XLS 请先另存为新版。签名、印章需按实际流程办理。

## 可选组件与排查

- **整页预览**使用 [LibreOffice](https://www.libreoffice.org/download/download-libreoffice/)。安装在默认位置或将 soffice 加入 PATH。首次排版可能需要几十秒，预览最多 20 页，Word 保留全文。分页会受字体和办公软件影响。
- **图片识别**使用 [Tesseract](https://github.com/tesseract-ocr/tesseract)，需要 chi_sim 和 eng 语言包。运行 `tesseract --list-langs` 核对。缺少组件时可粘贴文字或手动框选。
- **安装失败**请确认 Python 版本和 PyPI 网络连接。失败后输入 Y 可改用清华大学 PyPI 镜像，输入 N 退出。也可在项目目录运行 `.venv\Scripts\python.exe -m pip install -r requirements.txt` 后重试。端口冲突时先检查是否已有工作台运行。
- **隐私**请在个人电脑上使用。成员库和匹配规则可能保存在浏览器里。不要将本机服务暴露到公网。网页版的数据处理在访问者浏览器内完成。

[隐私与清理](PRIVACY.md) · [参与开发](CONTRIBUTING.md) · [更新记录](CHANGELOG.md) · [AGPL-3.0-only](LICENSE)

感谢 python-docx、openpyxl、lxml、Pillow、PyMuPDF、LibreOffice 和 Tesseract。预览交互参考 [Mozilla PDF.js](https://github.com/mozilla/pdf.js)。

