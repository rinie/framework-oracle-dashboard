// Builds and installs the Framework fork (github.com/rinie/framework), which
// supports DuckDB 2.0 and Quack. It isn't on npm. Run it again after npm install.
import {spawnSync} from "node:child_process";
import {existsSync, mkdirSync, readdirSync} from "node:fs";
import path from "node:path";

const COMMIT = "b7a1baed3260170fc30d979f606677f3f4143941";
const directory = path.resolve(".framework", COMMIT.slice(0, 7));

function run(command, cwd = directory) {
  console.log(`> ${command}`);
  const {status} = spawnSync(command, {cwd, shell: true, stdio: "inherit"});
  if (status !== 0) process.exit(status ?? 1);
}

const tarball = () => readdirSync(directory).find((name) => name.endsWith(".tgz"));

if (!existsSync(directory) || !tarball()) {
  mkdirSync(directory, {recursive: true});
  if (!existsSync(path.join(directory, ".git"))) run("git init -q");
  run(`git fetch -q --depth 1 https://github.com/rinie/framework ${COMMIT}`);
  run("git checkout -q FETCH_HEAD");
  run("npx -y yarn@1.22.22 install --frozen-lockfile");
  run("npx -y yarn@1.22.22 build");
  run("npm pack --ignore-scripts");
}

run(`npm install --no-save --no-audit --no-fund "${path.join(directory, tarball())}"`, process.cwd());
