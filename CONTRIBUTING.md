# 参与开发

在仓库根目录打开 PowerShell，运行以下命令。

```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -B -m unittest discover -s tests -v
.venv\Scripts\python.exe -B -X utf8 server.py --open
```

server.py 负责本机路由。formfill.py 与 universal.py 负责识别和回填，materials.py 处理资料，templates.py 与 docgen.py 生成文书，preview.py 和 proofreader.py 负责预览与圈注。studio.html 是工作台入口。

提交前运行测试，用两个虚构示例检查界面和导出结果。描述变更、复现步骤及影响的格式。仓库默认忽略未列入范围的文件，新增模块时检查 .gitignore。请勿提交个人文件、环境、日志和导出物。
