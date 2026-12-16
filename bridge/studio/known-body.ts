import { createHash } from 'node:crypto'
import type { Selection } from './selection.ts'

// Canonical component bodies shipped at de75b75. The full HTML, CSS,
// configuration bytes and feature flags are checked by the caller as well.
// The index is a bitmask of optional modules in the old build.
const prior = [
  "8f36ff04ad9b2d2db84b8cf81888fa384177d16b0232b839a881ad2ec9e93529",
  "8b95b7351a41be1c29a73d20f81bae05071c6e14d8f447cc591ed4ae91920a8c",
  "23879c8e3e7cdb6521f3fdb8d7fe0a5be96af9e61f91c62f96bcf8421f345e4e",
  "d81e0ebbef305afc52a808f241e42c7a6e0a7867037eca48e75109adb825c72f",
  "a47ef2f409998b4194740ba7ede9075aaf5f92c1a98dd23b72a60222b0eebd23",
  "d97233591b46cbe4fbf86d8a74cd12f42cb4f6b0689a4506fe5c450f8b1ef212",
  "a0b8ca46bdc1aca60d3cead25292829c478e921f326bfb2bec4bb4b0e8377814",
  "440b0d72897200e8322cdbbe7b6aecb5ed017fbe87bcf7e81b3e4ada302fba9a",
  "a7504182b7c4494f55b67576a24c1e2455738dffda9965c1ff64dc67fa2d5ad5",
  "7f56eb36367238d725ef249e698d2c188d957f15c9904a9c9853b287b6c38531",
  "376a40044140beb119347f0c771dcba24ab0f93e69d8f95d0f071d94f8e74c2a",
  "1f25f1b7eb1945f17add2610e190423f70c697f1fb24e1e6607d6cf80dbb9368",
  "0c6da4027271b050196a83658160157da1e66ec9f3818f0d5de90be63f5d3ca4",
  "0b8a0868f66bcd30b3ab5d72a883740556a72d2c9940ed78f63d64da3501854a",
  "e99a7e717b64a94ae4426ca21b9f51abaf3e3bbe8054f2621820c33fecb7bac4",
  "1e5de61a510eaa484f3c6adaef8125cc6b0f3dc9d012b22ebb322e09d334ec4c"
] as const

export function knownBody(choice:Selection,body:string) {
  const {ai,calendar,insights}=choice.studio
  const index=Number(ai)+2*Number(calendar)+4*Number(insights)+8*Number(choice.topicsDesk)
  return createHash('sha256').update(body).digest('hex')===prior[index]
}
