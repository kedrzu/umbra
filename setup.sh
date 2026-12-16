#!/bin/bash
set -e

# Umbra Personal Assistant - Setup Script
# Idempotent script that sets up everything needed to run the assistant

# This script lives at the project root; resolve it regardless of the caller's cwd.
PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && pwd)"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}╔════════════════════════════════════════════════════════════╗${NC}"
echo -e "${BLUE}║          Umbra Personal Assistant - Setup                  ║${NC}"
echo -e "${BLUE}╚════════════════════════════════════════════════════════════╝${NC}"
echo

# ==========================================
# Check required tools
# ==========================================
echo -e "${YELLOW}Checking prerequisites...${NC}"

check_tool() {
    if command -v "$1" &> /dev/null; then
        echo -e "  ${GREEN}✓${NC} $1"
        return 0
    else
        echo -e "  ${RED}✗${NC} $1 not found"
        return 1
    fi
}

MISSING_TOOLS=0

# Check for bun (needed for qmd and the umbra CLI)
if ! check_tool "bun"; then
    echo -e "  ${YELLOW}!${NC} bun not found - needed for qmd and the umbra CLI"
    echo "    Install with: curl -fsSL https://bun.sh/install | bash"
    MISSING_TOOLS=1
fi

if [ $MISSING_TOOLS -eq 1 ]; then
    echo
    echo -e "${RED}Error: Missing required tools. Please install them first.${NC}"
    exit 1
fi

# ==========================================
# Check for .env file
# ==========================================
echo
echo -e "${YELLOW}Checking configuration...${NC}"

if [ ! -f "$PROJECT_ROOT/.env" ]; then
    echo "  Creating .env file from .env.example..."
    cp "$PROJECT_ROOT/.env.example" "$PROJECT_ROOT/.env"
    echo -e "  ${YELLOW}!${NC} Please edit $PROJECT_ROOT/.env with your configuration"
    echo
    echo "  Required settings:"
    echo "    - OBSIDIAN_VAULT_PATH: Path to your Obsidian vault"
    echo
    read -p "  Press Enter after editing .env to continue..."
else
    echo -e "  ${GREEN}✓${NC} .env file exists"
fi

# Source .env file
set -a
source "$PROJECT_ROOT/.env"
set +a

# Validate paths
if [ -d "$OBSIDIAN_VAULT_PATH" ]; then
    echo -e "  ${GREEN}✓${NC} Obsidian vault found: $OBSIDIAN_VAULT_PATH"
else
    echo -e "  ${RED}✗${NC} Obsidian vault not found at: $OBSIDIAN_VAULT_PATH"
    exit 1
fi

# ==========================================
# Create symlink to Obsidian vault
# ==========================================
echo
echo -e "${YELLOW}Creating Obsidian vault symlink...${NC}"

OBSIDIAN_SYMLINK="$PROJECT_ROOT/obsidian"

if [ -L "$OBSIDIAN_SYMLINK" ]; then
    # Symlink exists, check if it points to the right place
    CURRENT_TARGET=$(readlink "$OBSIDIAN_SYMLINK")
    if [ "$CURRENT_TARGET" = "$OBSIDIAN_VAULT_PATH" ]; then
        echo -e "  ${GREEN}✓${NC} Symlink already exists and points to correct vault"
    else
        echo "  Updating symlink to point to correct vault..."
        rm "$OBSIDIAN_SYMLINK"
        ln -s "$OBSIDIAN_VAULT_PATH" "$OBSIDIAN_SYMLINK"
        echo -e "  ${GREEN}✓${NC} Symlink updated"
    fi
elif [ -e "$OBSIDIAN_SYMLINK" ]; then
    echo -e "  ${RED}✗${NC} $OBSIDIAN_SYMLINK exists but is not a symlink"
    echo "    Please remove it manually and re-run setup"
    exit 1
else
    ln -s "$OBSIDIAN_VAULT_PATH" "$OBSIDIAN_SYMLINK"
    echo -e "  ${GREEN}✓${NC} Created symlink: obsidian -> $OBSIDIAN_VAULT_PATH"
fi

# ==========================================
# Install qmd
# ==========================================
echo
echo -e "${YELLOW}Setting up qmd (semantic search for Obsidian)...${NC}"

if command -v qmd &> /dev/null; then
    echo -e "  ${GREEN}✓${NC} qmd already installed"
else
    echo "  Installing qmd..."
    bun add -g github:tobi/qmd

    if command -v qmd &> /dev/null; then
        echo -e "  ${GREEN}✓${NC} qmd installed"
    else
        echo -e "  ${RED}✗${NC} qmd installation failed"
        echo "    Try manually: bun add -g github:tobi/qmd"
        echo "    Make sure bun's global bin directory is in your PATH"
    fi
fi

# Configure qmd collection (if qmd is available)
if command -v qmd &> /dev/null; then
    echo "  Configuring qmd collection..."

    if qmd collection list 2>/dev/null | grep -q "obsidian"; then
        echo -e "  ${GREEN}✓${NC} Collection 'obsidian' already exists"
    else
        qmd collection add "$OBSIDIAN_VAULT_PATH" --name obsidian 2>/dev/null || true
        echo -e "  ${GREEN}✓${NC} Added vault collection"
    fi

    # Generate embeddings (skip if already done recently)
    echo "  Checking embeddings..."
    qmd embed 2>/dev/null || echo -e "  ${YELLOW}!${NC} Embedding generation skipped or failed"
fi

# ==========================================
# Generate configuration from templates
# ==========================================
echo
echo -e "${YELLOW}Generating configuration files from templates...${NC}"

# Get absolute path to qmd
QMD_PATH=$(command -v qmd 2>/dev/null || echo "qmd")

# Export all variables for envsubst
export OBSIDIAN_VAULT_PATH QMD_PATH

# Generate .mcp.json from template
envsubst < "$PROJECT_ROOT/.mcp.template.json" > "$PROJECT_ROOT/.mcp.json"
echo -e "  ${GREEN}✓${NC} Generated .mcp.json"

# .claude/settings.json is committed as-is (no template): it has no per-machine values,
# and the Claude Code sandbox already denies the agent writes to it.

# ==========================================
# umbra CLI (Gmail, Calendar, Todoist, ...)
# ==========================================
echo
echo -e "${YELLOW}Installing the umbra CLI...${NC}"
bun install --cwd "$PROJECT_ROOT" > /dev/null
echo -e "  ${GREEN}✓${NC} bun umbra"

# ==========================================
# OAuth Setup (optional)
# ==========================================
echo
echo -e "${BLUE}OAuth Setup${NC}"

# Gmail signs in through the CLI, in a browser: the user runs it, never the agent.
if ! bun --cwd "$PROJECT_ROOT" umbra gmail accounts 2>/dev/null | grep -q '@'; then
    echo -e "${YELLOW}Gmail:${NC} no account signed in. Store the OAuth client and sign in (README, \"Gmail\"):"
    echo -e "  ${BLUE}bun umbra gmail auth --login-hint <email>${NC}"
fi

# Calendar signs in the same way, with its own token (CALENDAR_TOKENS).
if ! bun --cwd "$PROJECT_ROOT" umbra calendar accounts 2>/dev/null | grep -q '@'; then
    echo -e "${YELLOW}Calendar:${NC} no account signed in. Sign in (the Google Calendar API must be enabled for the OAuth client):"
    echo -e "  ${BLUE}bun umbra calendar auth --login-hint <email>${NC}"
fi


# ==========================================
# Done
# ==========================================
echo
echo -e "${GREEN}╔════════════════════════════════════════════════════════════╗${NC}"
echo -e "${GREEN}║                    Setup Complete!                         ║${NC}"
echo -e "${GREEN}╚════════════════════════════════════════════════════════════╝${NC}"
echo
echo "To use the assistant:"
echo
echo "  Run Claude Code from the directory:"
echo -e "     ${BLUE}claude${NC}"
echo
echo "  Try a skill:"
echo -e "     ${BLUE}/on-my-plate${NC}"
echo
