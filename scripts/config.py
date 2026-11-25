"""brain.config.json: load, validate, and enumerate the workspace files that become graph nodes.

The builder, the panels builder and the server know only `Config`; globbing, skip rules and the structure-only
private layer live here. Schema: docs/config.md.

    cfg = load("brain.config.json")
    for layer, kind, relpath, area in cfg.iter_nodes():
        ...
"""
import json
import os
import sys
from pathlib import Path

ENV = "SBOS_CONFIG"
DEFAULT = "brain.config.json"
MISSING = "Second Brain OS: no brain.config.json — run the install guide (INSTALL.md)"
DEMO = Path(__file__).resolve().parent.parent / "demo" / "brain.config.json"
FALLBACK = ("Second Brain OS: no brain.config.json in the repo root — using the demo (demo/brain.config.json). "
            "Follow INSTALL.md to set up your workspace.")
KINDS = ("file", "run", "memory", "journal", "routine", "task", "skill", "dir", "area", "root")
TOP_KEYS = {"name", "root", "port", "refresh_minutes", "tailscale", "skip", "layers"}
LAYER_KEYS = {"glob", "kind", "area", "tasks", "dir", "structure_only"}
WILD = set("*?[")


class ConfigError(Exception):
    """Invalid config (bad JSON, wrong type, unknown kind). A missing file is MissingConfig."""


class MissingConfig(ConfigError):
    pass


def warn(msg):
    sys.stderr.write(f"Second Brain OS: warning: {msg}\n")


class Layer:
    def __init__(self, name, spec):
        if not isinstance(spec, dict):
            raise ConfigError(f"layer {name!r}: expected an object")
        for k in sorted(set(spec) - LAYER_KEYS):
            warn(f"layer {name!r}: unknown key {k!r} ignored")
        self.name = name
        globs = spec.get("glob", [])
        self.globs = [globs] if isinstance(globs, str) else list(globs)
        if not all(isinstance(g, str) and g for g in self.globs):
            raise ConfigError(f"layer {name!r}: glob must be a list of strings")
        self.structure_only = bool(spec.get("structure_only"))
        self.dir = spec.get("dir")
        if self.structure_only and not isinstance(self.dir, str):
            raise ConfigError(f"layer {name!r}: structure_only needs \"dir\"")
        self.kind = spec.get("kind", "file")
        if self.kind not in KINDS:
            raise ConfigError(f"layer {name!r}: kind {self.kind!r} is not one of {', '.join(KINDS)}")
        self.area = spec.get("area")
        if self.area not in (None, "folder"):
            raise ConfigError(f"layer {name!r}: area must be \"folder\" or absent")
        self.tasks = spec.get("tasks")
        if self.tasks is not None and not isinstance(self.tasks, str):
            raise ConfigError(f"layer {name!r}: tasks must be a file path")


class Config:
    def __init__(self, path, data, fallback=False):
        if not isinstance(data, dict):
            raise ConfigError("config must be a JSON object")
        for k in sorted(set(data) - TOP_KEYS):
            warn(f"unknown key {k!r} ignored")
        self.path = Path(path).resolve()
        self.fallback = fallback  # no config of the owner: the demo is used
        self.name = str(data.get("name") or "workspace")
        self.root_text = str(data.get("root") or ".")  # as written: brain.json keeps this, never the absolute path
        root = Path(self.root_text).expanduser()
        self.root = (root if root.is_absolute() else self.path.parent / root).resolve()
        self.root_shown = _home_rel(root) if root.is_absolute() else self.root_text  # brain.json: no home path in the data
        self.port = int(data.get("port") or 8800)
        self.refresh_minutes = int(data.get("refresh_minutes") or 10)
        self.tailscale = bool(data.get("tailscale"))
        self.skip = set(data.get("skip") or [".git", "node_modules", "dist", ".DS_Store"])
        layers = data.get("layers")
        if not isinstance(layers, dict) or not layers:
            raise ConfigError("\"layers\" must be a non-empty object")
        self.layers = [Layer(k, v) for k, v in layers.items()]  # JSON object order = ring order, inside out
        self.private_dirs = [l.dir.strip("/") for l in self.layers if l.structure_only]

    # ---------- queries ----------

    def layer_names(self):
        return [l.name for l in self.layers]

    def private_layers(self):
        return [l.name for l in self.layers if l.structure_only]

    def task_files(self):
        """[(layer, relpath)] of every layer's `tasks` file."""
        return [(l, l.tasks) for l in self.layers if l.tasks]

    def is_private(self, rel):
        """True if relpath (str or Path, relative to root) is inside a structure-only folder: never read it."""
        parts = Path(rel).parts
        return any(parts[:len(Path(d).parts)] == Path(d).parts for d in self.private_dirs)

    def skipped(self, rel):
        return any(p in self.skip for p in Path(rel).parts)

    def resolve(self, rel):
        """Absolute path for a relpath inside root, or None if it escapes root."""
        p = (self.root / rel).resolve()
        return p if p.is_relative_to(self.root) else None

    def abspath(self, rel):
        """Absolute path of a node path: relative to root, or ~/… and /… from a home or absolute glob."""
        return Path(rel).expanduser() if rel.startswith(("~/", "/")) else self.root / rel

    # ---------- nodes ----------

    def iter_nodes(self):
        """(layer, kind, relpath, area) for every file the config names. The first layer that matches a file owns it;
        a layer's `tasks` file is yielded by that layer only; files under skip folders, outside root or inside a private folder (for non-private layers) are left out.
        Structure-only layers yield files and folders by name only (os.scandir), contents are never opened."""
        seen = set()
        reserved = {l.tasks for l in self.layers if l.tasks}  # a tasks file belongs to its own layer, not to an earlier glob
        for layer in self.layers:
            if layer.structure_only:
                yield from self._structure(layer, seen)
                continue
            for pattern in layer.globs:
                prefix = _prefix(pattern)
                if pattern.startswith(("~/", "/")):
                    yield from self._outside(layer, pattern, seen)
                    continue
                pat = pattern + "/*" if pattern.endswith("**") else pattern  # Path.glob("a/**") yields only folders
                for p in sorted(self.root.glob(pat)):
                    rel = p.relative_to(self.root).as_posix()
                    if rel in seen or rel in reserved or self.skipped(rel) or self.is_private(rel) or not p.is_file():
                        continue
                    real = p.resolve()
                    if not real.is_relative_to(self.root) or self.is_private(real.relative_to(self.root)):
                        continue  # a symlink out of root or into the private folder
                    seen.add(rel)
                    yield layer.name, layer.kind, rel, _area(layer, prefix, rel)
            if layer.tasks:
                p = self.root / layer.tasks
                if p.is_file() and layer.tasks not in seen and not self.is_private(layer.tasks):
                    seen.add(layer.tasks)
                    yield layer.name, "file", layer.tasks, layer.name

    def _outside(self, layer, pattern, seen):
        """A glob that starts with ~/ or /: expanded as is, outside root; the node path keeps ~/ for the home folder."""
        pat = Path(pattern + "/*" if pattern.endswith("**") else pattern).expanduser()
        prefix = _prefix(_home_rel(Path(pattern).expanduser()))  # in the same ~/ form as the node path
        top = Path(pat.anchor)
        for p in sorted(top.glob(str(pat.relative_to(top)))):
            rel = _home_rel(p)
            if rel in seen or self.skipped(rel) or not p.is_file():
                continue
            real = p.resolve()
            if real.is_relative_to(self.root) and self.is_private(real.relative_to(self.root)):
                continue  # an absolute pattern into the private folder
            seen.add(rel)
            yield layer.name, layer.kind, rel, _area(layer, prefix, rel)

    def _structure(self, layer, seen):
        top = self.root / layer.dir
        if not top.is_dir() or top.is_symlink():
            return
        stack = [top]
        while stack:
            d = stack.pop()
            with os.scandir(d) as it:
                entries = sorted(it, key=lambda e: e.name)
            for e in entries:
                if e.name in self.skip:
                    continue
                rel = Path(e.path).relative_to(self.root).as_posix()
                if rel in seen:
                    continue
                seen.add(rel)
                is_dir = e.is_dir(follow_symlinks=False)
                yield layer.name, "dir" if is_dir else "file", rel, layer.name
                if is_dir:
                    stack.append(Path(e.path))


def _prefix(pattern):
    """Literal leading segments of a glob: "apps/*/**" -> ("apps",)."""
    out = []
    for seg in pattern.split("/"):
        if set(seg) & WILD:
            break
        out.append(seg)
    return tuple(out)


def _home_rel(p):
    """An absolute path under the home folder as ~/…, any other as is."""
    p, home = Path(p), Path.home()
    if not p.is_relative_to(home):
        return p.as_posix()
    rel = p.relative_to(home).as_posix()
    return "~" if rel == "." else "~/" + rel


def _area(layer, prefix, rel):
    if layer.area != "folder":
        return layer.name
    parts = rel.split("/")
    # the first folder after the literal prefix; a file directly at the prefix level has no folder
    return parts[len(prefix)] if len(parts) > len(prefix) + 1 else layer.name


def config_path(arg=None):
    return Path(arg or os.environ.get(ENV) or DEFAULT).expanduser()


def load(path=None):
    """Config from path (or $SBOS_CONFIG, or ./brain.config.json). MissingConfig if a named file is missing;
    no name and no ./brain.config.json — the demo config, with FALLBACK on stderr."""
    p = config_path(path)
    fallback = not (path or os.environ.get(ENV)) and not p.is_file()
    if fallback:
        sys.stderr.write(FALLBACK + "\n")
        p = DEMO
    if not p.is_file():
        raise MissingConfig(MISSING)
    try:
        data = json.loads(p.read_text(encoding="utf-8"))
    except ValueError as e:
        raise ConfigError(f"{p.name}: invalid JSON ({e})") from None
    return Config(p, data, fallback)


def load_or_exit(path=None):
    """load() for command-line entry points: a missing named config prints MISSING and exits 2, an invalid one exits 2 too."""
    try:
        return load(path)
    except MissingConfig as e:
        sys.stderr.write(f"{e}\n")
        sys.exit(2)
    except ConfigError as e:
        sys.stderr.write(f"Second Brain OS: {e}\n")
        sys.exit(2)


if __name__ == "__main__":  # python3 scripts/config.py [--config P] — print the resolved root (for rebuild.sh)
    import argparse
    ap = argparse.ArgumentParser(description="print the workspace root of brain.config.json")
    ap.add_argument("--config")
    print(load_or_exit(ap.parse_args().config).root)
