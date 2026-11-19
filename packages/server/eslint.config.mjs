import eslint from '@eslint/js'
import globals from 'globals'
import tsEslint from 'typescript-eslint'
import importPlugin from 'eslint-plugin-import'
import peculiar from '@yinxulai/eslint-plugin-peculiar'

export default [
  eslint.configs.recommended,
  ...tsEslint.configs.recommended,
  importPlugin.flatConfigs.recommended,
  importPlugin.flatConfigs.typescript,
  ...peculiar.configs['flat/strict'],
  { languageOptions: { globals: globals.node } },
  {
    rules: {
      'semi': ['error', 'never'],
      'quotes': ['error', 'single'],
      'import/no-unresolved': ['off'],
      'import/no-named-as-default': ['off'],
      'import/order': ['error', {
        'groups': [['builtin', 'external'], ['internal', 'parent', 'sibling'], ['index', 'object'], 'type'],
      }],
    }
  },
  {
    ignores: [
      'node_modules/**',
      'coverage/**',
      'output/**',
      'old/**'
    ]
  }
]
