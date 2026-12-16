#!/usr/bin/env python3
"""Check a saved buildx imagetools inspect --raw index offline."""

import argparse
import json
import re
import sys

OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json"
DOCKER_MANIFEST = "application/vnd.docker.distribution.manifest.v2+json"
INDEX_TYPES = {
    "application/vnd.oci.image.index.v1+json",
    "application/vnd.docker.distribution.manifest.list.v2+json",
}
ARCHES = ("amd64", "arm64")
REF_TYPE = "vnd.docker.reference.type"
REF_DIGEST = "vnd.docker.reference.digest"


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def invalid_constant(_):
    raise ValueError("invalid JSON constant")


def check(index):
    if not isinstance(index, dict) or type(index.get("schemaVersion")) is not int or index["schemaVersion"] != 2:
        raise ValueError("expected schemaVersion 2")
    media = index.get("mediaType")
    if not isinstance(media, str) or media not in INDEX_TYPES:
        raise ValueError("expected OCI index or Docker manifest list")
    if not isinstance(index.get("manifests"), list):
        raise ValueError("expected manifests array")

    images = {}
    seen = set()
    references = []
    for i, entry in enumerate(index["manifests"]):
        where = f"manifests[{i}]"
        if not isinstance(entry, dict) or entry.get("mediaType") not in (OCI_MANIFEST, DOCKER_MANIFEST):
            raise ValueError(f"{where}: expected image manifest")
        if type(entry.get("size")) is not int or entry["size"] <= 0:
            raise ValueError(f"{where}: invalid size")
        digest = entry.get("digest")
        if not isinstance(digest, str) or not re.fullmatch(r"sha256:[0-9a-f]{64}", digest):
            raise ValueError(f"{where}: invalid SHA-256 digest")
        if digest in seen:
            raise ValueError(f"{where}: duplicate digest")
        seen.add(digest)

        platform = entry.get("platform")
        if not isinstance(platform, dict):
            raise ValueError(f"{where}: missing or invalid platform")
        annotations = entry.get("annotations", {})
        if not isinstance(annotations, dict) or not all(isinstance(v, str) for v in annotations.values()):
            raise ValueError(f"{where}: invalid annotations")
        os_name, arch = platform.get("os"), platform.get("architecture")
        if (os_name, arch) == ("unknown", "unknown"):
            if entry["mediaType"] != OCI_MANIFEST or annotations.get(REF_TYPE) != "attestation-manifest":
                raise ValueError(f"{where}: expected buildx attestation")
            references.append((where, annotations.get(REF_DIGEST)))
        elif os_name == "linux" and arch in ARCHES:
            if REF_TYPE in annotations or REF_DIGEST in annotations or "artifactType" in entry:
                raise ValueError(f"{where}: expected runnable image")
            if arch in images:
                raise ValueError(f"{where}: duplicate linux/{arch}")
            images[arch] = digest
        else:
            raise ValueError(f"{where}: unsupported or incomplete platform")

    for arch in ARCHES:
        if arch not in images:
            raise ValueError(f"missing linux/{arch}")
    # Attestations may precede their subjects in the index.
    for where, target in references:
        if target not in images.values():
            raise ValueError(f"{where}: attestation must reference a platform image")
    return len(references)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", default="-", help="raw JSON file or - for stdin")
    args = parser.parse_args()
    try:
        if args.file == "-":
            raw = sys.stdin.buffer.read()
        else:
            with open(args.file, "rb") as source:
                raw = source.read()
        index = json.loads(raw, object_pairs_hook=unique_object, parse_constant=invalid_constant)
        count = check(index)
    except (OSError, ValueError, RecursionError) as error:
        sys.exit(f"check-image: {error}")
    print(f"OK linux/amd64 linux/arm64 attestations={count}")


if __name__ == "__main__":
    main()
