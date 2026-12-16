import { createHash } from 'node:crypto'
import type { Selection } from './selection.ts'

// Canonical component bodies shipped at de75b75. HTML,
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

// The first three releases share an exact stylesheet for each module set.
// Verify the complete pair so edits cannot be erased by a later recompile.
const beforeOverview = [
  "11205223407f20cbb14e5c06f2fb134b1868bb6fbfa37dddb10ebfe507b70081",
  "e01a514780e596e61fcfeab231445a70c0937036bce7a44e71c4ea09ea26b564",
  "e7e99d3e785cd0a7c26e3dee6d33f85df8724fcefbe76b0e8f4acdb3693e1f43",
  "81ec37140af7e6398f968737bab79f8ca94f1b78dfbe55eeadc7d4d691f547c3",
  "8025ad162eae2236fa01922004b1325d948af069b17e5a491e9e1441dbf25cc8",
  "4fc3afb60c5985de2e36f2f3ed26d379efea599a0152cdf810fcd9155ec1d075",
  "46ad36b3a3535ef551345d05ec4847b9317c06cb14789307ad0f6c968b5e2bf5",
  "c12847379e07646e5c2756692b0c83660668124c78135b10f8a6353146874fe5",
  "4b42a20b0e1888c5a4c1b9e1f923d744dbfb7dcc2b8ecead324ca02b58eb1b3f",
  "9f0e6c31dffb9a92834220e7a16fe588e03e7fa3c0ddb66e95bdf18b5900cd2d",
  "52043ad96ca0221084e0a3aa19b109fdb73888f3b4078d9c13ff8b44d5fea3a1",
  "b3e5ef2d9be0f0ada4f1d26a3268bd066693490305df1f3408e6510beaead5eb",
  "d10815cb0da63c990bb86baa69bef5e087f056729667532c1360a153ec3908f5",
  "574cdcf0005fa1fdfe8b301e0ad44d3e874c018ec687013efccc56a5b609fef8",
  "b877d7853cc641c17f8e0d8ae2d04cb2aac7bca7eaed6fb03afa5f8479c0a529",
  "9704a0ec3469a6a776b4082b59b4262aa0ab8f880402300a17e048ae5bb38ab2"
] as const
const previousStyles = [
  "e1974ef5c7cca73e7fff63c4fe2e95e487a5cb255375c93f01ebbbfba21a9216",
  "8ac60d6b57306f035f9f6190eb920ff462aab28bda126f6538915ad0d2d0c9b7",
  "c1e30d5fbb90faaa83e280928999ca0cf0278ce3ba503095efff33b8a00f64e9",
  "37be17ee6e2d43152152bff28f4e30f1c23716b998f3611c3e6eef8705643adf",
  "23d5c18195fdd7725a13f4c07690fbff6d2071f2ba92af18ac5d1c23dd856bfe",
  "d8747db438d8e6ce8e86e51e20d42e8a425df98b89659b129278747910486c4d",
  "90b309798c4ec5ab83061fd7559ecedfab1bffa8d9930167a96bd685cc12c3b9",
  "1f734382e67df1f8f02d14565c58d23bf782ab75f36d453ff0429400ab262be3",
  "3b8cd8d02d3efa44b85016c441c83c37d0f56922110c9e2b3c980d38304f9e7e",
  "dae45f922ef3e8cafecbfbcc7658eee827a370d908f6d9af6ecd5e991ac13a88",
  "e6b2adba5c05b1ca7503410d01067e016b499508e055bace1db35d2f9f516264",
  "9495e106ef9208b5dad95d4dd90d713b6e9b17858df739aa93af6d0975e08922",
  "496a933edf479ca1b1810af87fc5f52f2401fd626c6c39dcf91210cfc1c0755c",
  "d0b211f971e58a2ae1e2369a5cfa74fb36fde7c8fca9a082feb4000b079da066",
  "f068c08b73a85077913368a2f28a5399c81600fad5d506c11d23e87028f1107a",
  "384576d95994206b7b3ab553d278baf3e8cbc5c0876f856997a2e9016f68fb91"
] as const

const digest = (value:string) => createHash('sha256').update(value).digest('hex')
export function knownBody(choice:Selection,body:string,css:string) {
  const {ai,calendar,insights,accent}=choice.studio
  const index=Number(ai)+2*Number(calendar)+4*Number(insights)+8*Number(choice.topicsDesk)
  const hash=digest(body)
  if (hash!==prior[index] && hash!==beforeTiming[index] && hash!==beforeOverview[index]) return false
  const token='\n:root {--accent:'+accent+'}\n'
  if (css.split(token).length!==2) return false
  return digest(css.replace(token,'\n:root {--accent:!}\n'))===previousStyles[index]
}
