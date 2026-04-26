# completions

> Generate shell completions

## Usage

```
Usage:   nifty completions

Description:

  Generate shell completions.

  To enable shell completions for this program add the following line to your ~/.bashrc or similar:

      source <(nifty completions [shell])

      For more information run nifty completions [shell] --help

Options:

  -h, --help  - Show this help.

Commands:

  bash  - Generate shell completions for bash.
  fish  - Generate shell completions for fish.
  zsh   - Generate shell completions for zsh.
```

## Examples

```bash
# Bash — append to ~/.bashrc
echo 'source <(nifty completions bash)' >> ~/.bashrc

# Zsh — append to ~/.zshrc
echo 'source <(nifty completions zsh)' >> ~/.zshrc

# Fish — write to the autoloaded completions directory
nifty completions fish > ~/.config/fish/completions/nifty.fish
```

Completions are static (driven by the cliffy command tree) — they don't introspect your accounts or projects. Tab-completing project ids / `nice_id`s is not supported.
