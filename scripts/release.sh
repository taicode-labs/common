#!/bin/bash

# 自动发布脚本
# 用法: ./scripts/release.sh <package> <version>
# 示例: ./scripts/release.sh base 1.7.6

set -e

# 颜色定义
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# 参数检查
if [ $# -ne 2 ]; then
    echo -e "${RED}错误: 参数不足${NC}"
    echo "用法: $0 <package> <version>"
    echo "示例: $0 base 1.7.6"
    echo ""
    echo "可用的包:"
    echo "  - base    (@taicode/common-base)"
    echo "  - web     (@taicode/common-web)"
    echo "  - server  (@taicode/common-server)"
    exit 1
fi

PACKAGE=$1
VERSION=$2

# 验证包名
if [[ ! "$PACKAGE" =~ ^(base|web|server)$ ]]; then
    echo -e "${RED}错误: 无效的包名 '$PACKAGE'${NC}"
    echo "有效的包名: base, web, server"
    exit 1
fi

# 验证版本格式
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    echo -e "${RED}错误: 无效的版本格式 '$VERSION'${NC}"
    echo "版本格式应为: x.y.z (例如: 1.7.6)"
    exit 1
fi

PACKAGE_DIR="packages/$PACKAGE"
PACKAGE_JSON="$PACKAGE_DIR/package.json"

# 检查包目录是否存在
if [ ! -d "$PACKAGE_DIR" ]; then
    echo -e "${RED}错误: 包目录不存在: $PACKAGE_DIR${NC}"
    exit 1
fi

# 获取包名
PACKAGE_NAME=$(node -p "require('./$PACKAGE_JSON').name")

echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}准备发布 $PACKAGE_NAME v$VERSION${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""

# 检查当前分支
CURRENT_BRANCH=$(git branch --show-current)
if [ "$CURRENT_BRANCH" != "main" ]; then
    echo -e "${YELLOW}警告: 当前分支是 '$CURRENT_BRANCH'，不是 'main'${NC}"
    read -p "是否继续? (y/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${RED}已取消${NC}"
        exit 1
    fi
fi

# 检查是否有未提交的更改
if [[ -n $(git status -s) ]]; then
    echo -e "${YELLOW}警告: 存在未提交的更改${NC}"
    git status -s
    read -p "是否继续? (y/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo -e "${RED}已取消${NC}"
        exit 1
    fi
fi

# 获取当前版本
CURRENT_VERSION=$(node -p "require('./$PACKAGE_JSON').version")
echo -e "当前版本: ${YELLOW}$CURRENT_VERSION${NC}"
echo -e "新版本: ${GREEN}$VERSION${NC}"
echo ""

# 确认发布
read -p "确认发布? (y/N): " -n 1 -r
echo
if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo -e "${RED}已取消${NC}"
    exit 1
fi

# 更新 package.json 版本
echo -e "${GREEN}[1/6]${NC} 更新 package.json 版本..."
cd "$PACKAGE_DIR"
npm version "$VERSION" --no-git-tag-version
cd ../..

# 运行测试
echo -e "${GREEN}[2/6]${NC} 运行测试..."
cd "$PACKAGE_DIR"
npm test
cd ../..

# 构建
echo -e "${GREEN}[3/6]${NC} 构建包..."
cd "$PACKAGE_DIR"
npm run build
cd ../..

# 提交更改
echo -e "${GREEN}[4/6]${NC} 提交更改..."
git add "$PACKAGE_JSON"
git commit -m "chore($PACKAGE): 发布版本 $VERSION"

# 创建标签
echo -e "${GREEN}[5/6]${NC} 创建 Git 标签..."
TAG_NAME="$PACKAGE-v$VERSION"
git tag "$TAG_NAME"

# 推送到远程
echo -e "${GREEN}[6/7]${NC} 推送到远程仓库..."
git push origin "$CURRENT_BRANCH"
git push origin "$TAG_NAME"

# 创建 GitHub Release
echo -e "${GREEN}[7/7]${NC} 创建 GitHub Release..."
if command -v gh &> /dev/null; then
  gh release create "$TAG_NAME" \
    --title "$PACKAGE_NAME $VERSION" \
    --notes "发布 $PACKAGE_NAME 版本 $VERSION

## 变更内容
请查看提交历史获取详细变更。

## 安装
\`\`\`bash
npm install $PACKAGE_NAME@$VERSION
\`\`\`" \
    --latest
  
  echo -e "${GREEN}GitHub Release 创建成功${NC}"
else
  echo -e "${YELLOW}警告: 未找到 gh 命令，跳过 Release 创建${NC}"
  echo -e "${YELLOW}请手动在 GitHub 上创建 Release: https://github.com/taicode-labs/common/releases/new?tag=$TAG_NAME${NC}"
fi

echo ""
echo -e "${GREEN}========================================${NC}"
echo -e "${GREEN}发布完成！${NC}"
echo -e "${GREEN}========================================${NC}"
echo ""
echo -e "包名: ${YELLOW}$PACKAGE_NAME${NC}"
echo -e "版本: ${YELLOW}v$VERSION${NC}"
echo -e "标签: ${YELLOW}$TAG_NAME${NC}"
echo ""
if command -v gh &> /dev/null; then
  echo -e "GitHub Release 已创建，Actions 将自动发布到 NPM"
  echo -e "查看 Release: https://github.com/taicode-labs/common/releases/tag/$TAG_NAME"
else
  echo -e "请在 GitHub 上创建 Release 以触发自动发布"
  echo -e "创建 Release: https://github.com/taicode-labs/common/releases/new?tag=$TAG_NAME"
fi
echo -e "查看 Actions 进度: https://github.com/taicode-labs/common/actions"
echo ""
