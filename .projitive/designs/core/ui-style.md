# UI Style

## Visual Language

### Tone & Personality
- **Purpose**: Shared library monorepo (`@taicode/common`) — provides cross-environment utilities and React components
- **Tone**: Utility-focused, lightweight, dependency-minimal
- **Philosophy**: Shared primitives consumed by product projects; no independent UI

### This Project Has No Independent UI

`@taicode/common` is a **shared library**, not a product with its own user interface:
- `web/` root directory is empty — no standalone frontend
- `packages/web/` exports React components and hooks for consuming projects
- Design tokens and visual language are **inherited from consuming projects**

### Design Token Inheritance

Components in `@taicode/common-web` use CSS custom properties from **consuming projects**:

| Token Source | Example |
|-------------|---------|
| Consuming project `styles.css` | `--primary`, `--radius`, `--font-sans` |
| TailwindCSS | Utility classes like `bg-primary`, `text-foreground` |
| shadcn/ui | Component styles from consuming project's shadcn installation |

---

## Components and Patterns

### Available `@taicode/common-web` UI Components

| Component | File | Purpose |
|-----------|------|---------|
| `Toaster` | `toaster/` | Toast notification wrapper (Sonner-based, catches `SystemError`/`UserError`) |
| `LoadingButton` | `loading-button/` | Button with loading spinner state |
| `Signin` | `signin/` | Sign-in form component |
| `SizeProvider` | `size-provider/` | Responsive size context for breakpoints |

### Shared Utilities

| Utility | Purpose |
|---------|---------|
| `useObserver` hook | Intersection observer |
| `cache-api/` | API response caching |
| `side-cache/` | Client-side caching |

### Styling Constraints

- Components use TailwindCSS utility classes
- **No hardcoded colors** — rely on CSS custom properties from consuming project
- Motion: `framer-motion` as peer dependency
- Toast: `sonner` for notifications

---

## Accessibility

### Accessibility Rules for Shared Components

Since these components are consumed by product projects, they follow the **same accessibility rules as consuming projects**:

- Focus management via Radix UI primitives
- Keyboard navigation via Radix/shadcn components
- ARIA attributes via Radix defaults
- Color contrast governed by consuming project's token system

### Component-Specific Accessibility

**`Toaster`**:
- Errors automatically categorized and announced
- Focus management for toast dismissal

**`LoadingButton`**:
- `aria-busy="true"` when loading
- `aria-disabled` when loading
- Loading spinner has `aria-hidden="true"`

---

## Relationship to Taicode Design System

This project is **part of the taicode design system** as a shared primitive library:

| Project | Role |
|---------|------|
| `taicode/common` | Shared utilities and React components |
| `taicode/release` | Defines the taicode UI style (design tokens, components) |
| `taicode/open-trade` | Defines the taicode UI style |
| `taicode/notice` | Defines the taicode UI style |

### Design System Reference

For the taicode visual language, colors, typography, and tokens, see:
- `taicode/release/.projitive/designs/core/ui-style.md`
- `taicode/notice/.projitive/designs/core/ui-style.md`

---

## Change Triggers

Update this document when:
1. New UI components are added to `packages/web/source/`
2. Accessibility patterns change for shared components
3. Peer dependency (framer-motion, sonner) versions change significantly
4. New consuming projects require token changes
