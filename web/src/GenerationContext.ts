import { createContext } from 'react'

// Workspace responses expose capabilities, not the deployment or billing account.
export const GenerationContext = createContext<'local' | 'service' | 'unavailable' | 'unknown'>('unknown')
