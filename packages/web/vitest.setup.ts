// Import jest-dom matchers and extend vitest's expect manually
import * as matchers from '@testing-library/jest-dom/matchers'
import { expect } from 'vitest'

expect.extend(matchers)
