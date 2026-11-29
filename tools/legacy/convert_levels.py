"""Convertit les 140 niveaux de l'ancien jeu en fichiers texte.

Usage : python -I tools/legacy/convert_levels.py <chemin de sokoban-complet>
"""
import json
import sys
from collections import deque
from pathlib import Path

WORLDS = ["classique", "prairie", "canyon", "volcan", "glace", "ciel", "espace"]
DIRS = [(0, -1), (0, 1), (-1, 0), (1, 0)]
# Niveaux (0-based) ayant 2 caisses en trop dans l'original.
EXTRA_BOX_LEVELS = {3, 104}

ROOT = Path(__file__).resolve().parent.parent.parent


def bfs(grid, start, boxes_block):
    """Distances depuis start sur les cases non-mur."""
    h = len(grid)
    dist = {start: 0}
    q = deque([start])
    while q:
        x, y = q.popleft()
        for dx, dy in DIRS:
            nx, ny = x + dx, y + dy
            if not (0 <= ny < h and 0 <= nx < len(grid[ny])) or (nx, ny) in dist:
                continue
            c = grid[ny][nx]
            if c == "#" or (boxes_block and c in "$*"):
                continue
            dist[(nx, ny)] = dist[(x, y)] + 1
            q.append((nx, ny))
    return dist


def is_wall(grid, x, y):
    if y < 0 or y >= len(grid) or x < 0 or x >= len(grid[y]):
        return True
    return grid[y][x] == "#"


def is_corner(grid, x, y):
    vert = is_wall(grid, x, y - 1) or is_wall(grid, x, y + 1)
    horiz = is_wall(grid, x - 1, y) or is_wall(grid, x + 1, y)
    return vert and horiz


def convert(index, rows):
    grid = [list(r) for r in rows]
    width = max(len(r) for r in grid)
    for r in grid:
        r.extend(" " * (width - len(r)))
    player = [(x, y) for y, r in enumerate(grid) for x, c in enumerate(r) if c in "@+"]
    if len(player) != 1:
        raise SystemExit(f"niveau {index + 1}: {len(player)} joueurs")
    player = player[0]
    boxes = [(x, y) for y, r in enumerate(grid) for x, c in enumerate(r) if c in "$*"]
    goals = sum(1 for r in grid for c in r if c in ".*+")

    if len(boxes) != goals:
        if index in EXTRA_BOX_LEVELS and len(boxes) - goals == 2:
            # Distance en ignorant les caisses (murs seulement) : avec les caisses
            # comme obstacles, elles ne seraient jamais atteintes.
            dist = bfs(grid, player, boxes_block=False)
            loose = [b for b in boxes if grid[b[1]][b[0]] == "$"]  # ordre de lecture
            # tri stable : distance décroissante, égalité -> premier en lecture
            loose.sort(key=lambda b: -dist[b])
            removed = loose[:2]
            for x, y in removed:
                grid[y][x] = " "
            print(f"niveau {index + 1}: {len(boxes)} caisses / {goals} objectifs, "
                  f"caisses retirées (x,y) : {removed}")
        else:
            raise SystemExit(f"niveau {index + 1}: {len(boxes)} caisses / {goals} objectifs")

    # Préférence : cases atteignables sans pousser, hors coin ; puis (niveaux
    # très serrés) cases atteignables en ignorant les caisses, hors coin ; puis coins.
    cands = []
    for blocked, allow_corner in ((True, False), (False, False), (False, True)):
        dist = bfs(grid, player, boxes_block=blocked)
        for p in sorted(dist, key=lambda p: dist[p]):
            if (p != player and grid[p[1]][p[0]] == " " and p not in cands
                    and (allow_corner or not is_corner(grid, *p))):
                cands.append(p)
        if len(cands) >= 3:
            if (blocked, allow_corner) != (True, False):
                print(f"niveau {index + 1}: départs en repli ({'coins autorisés' if allow_corner else 'caisses ignorées'})")
            break
    if len(cands) < 3:
        raise SystemExit(f"niveau {index + 1}: pas assez de départs libres")
    for digit, (x, y) in zip("234", cands[:3]):
        grid[y][x] = digit
    return ["".join(r) for r in grid]


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: convert_levels.py <sokoban-complet>")
    sys.path.insert(0, sys.argv[1])
    from sokobanXSBLevels import SokobanXSBLevels  # noqa: E402

    if len(SokobanXSBLevels) != 140:
        raise SystemExit(f"{len(SokobanXSBLevels)} niveaux au lieu de 140")
    out = ROOT / "levels" / "main"
    out.mkdir(parents=True, exist_ok=True)
    main_list = []
    for i, rows in enumerate(SokobanXSBLevels):
        lines = convert(i, rows)
        name = f"{i + 1:03d}"
        text = f"name: Niveau {i + 1}\nworld: {WORLDS[i // 20]}\n---\n" + "\n".join(lines) + "\n"
        with open(out / f"{name}.txt", "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        main_list.append(f"main/{name}.txt")
    with open(ROOT / "levels" / "manifest.json", "w", encoding="utf-8", newline="\n") as f:
        json.dump({"main": main_list, "coop": []}, f, indent=2)
        f.write("\n")
    print(f"{len(main_list)} niveaux écrits")


main()
