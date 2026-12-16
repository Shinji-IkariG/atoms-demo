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

// Canonical bodies from the last release before per-shot timing, revision 074efdd.
// This list is keyed by the same four flags. It does not match modified code.
const beforeTiming = [
  "d6dc4b035a0cbd80ec29a6bdac9333fdd1afe34e75534131e5228ec3cde1e5f7",
  "5516b64f8c8a6ef00df34a8f593945b24809bb62fb206ea7645ff2a1bfc38460",
  "dbd94cee3ced00a7efca23aae0a770cfbaaf78ed6fe5e457683e959fcd936954",
  "2474ac7e914f34694a9a910628401aedb9e3fac4eccb347c81b6e79c973dad0f",
  "10aed5127e67d0feaa97783699bf8baf38ae78907021b2e627886d84aa5a1a8f",
  "88ecb70af28c0fd4b54e2147521bc80b3625b465fdddb7bbd4e9a31023b1cad1",
  "7fd8aaeb49dc32f8077c59cb23e79d0188a11054706d1765313f385ac9414117",
  "2eda53708132e22ee9e86ebbdbf8947d120686abafbaa5329796b2d2e9453e50",
  "b2ffa769799cc9bf7be7dc5afe0d233575902fcdb86a97bb1cb4c7d1b3627374",
  "ebf9672f40b8b11229933f1c8910fa1bef8b20c6ed6e79f50cdcdf66691b211d",
  "78eb58b069917aec2704acaaf8622bc4b82570467177441b6550a14f7ce1411e",
  "1c260fb6a61733627001456df513e3aa4921d4190087f434c866140596cf0fdf",
  "3369d751ddfbf00ca399affde20f60aafc838e76eca4dbfeca131aa4a192d0a5",
  "cf9a24d6faaef723111de5b8dbca8203b54786f1b1ae5847073bea466f82b623",
  "1f3324eb498fdcc8e93f44fc469fcb122698fcbf192f5bf743eee1d263ebfc6a",
  "dd8bfabac42bcba643713583e95307a577a8f1d1f565a92115bda795a31fddc7"
] as const

export function knownBody(choice:Selection,body:string) {
  const {ai,calendar,insights}=choice.studio
  const index=Number(ai)+2*Number(calendar)+4*Number(insights)+8*Number(choice.topicsDesk)
  const hash = createHash('sha256').update(body).digest('hex')
  return hash===prior[index] || hash===beforeTiming[index]
}
