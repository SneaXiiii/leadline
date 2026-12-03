import { leadlineEslint } from "@leadline/config/eslint";

export default leadlineEslint({
  tsconfigRootDir: import.meta.dirname,
  nextAppDirs: ["apps/web"],
});
