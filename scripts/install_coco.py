"""Download official COCO 2017 archives and extract the detection inputs."""
import argparse
import shutil
from pathlib import Path
from urllib.error import URLError
from urllib.request import urlopen
from zipfile import ZipFile


SOURCES = {
    "val2017.zip": "zips",
    "annotations_trainval2017.zip": "annotations",
    "train2017.zip": "zips",
}
HOSTS = (
    "https://images.cocodataset.org",
    "https://storage.googleapis.com/coco-dataset",
)


def install(root, filename, folders, annotation_names=()):
    archive = root / filename
    if not archive.exists():
        temporary = archive.with_suffix(".partial")
        for host in HOSTS:
            url = f"{host}/{SOURCES[filename]}/{filename}"
            print(f"Downloading {url}", flush=True)
            try:
                with urlopen(url, timeout=30) as response, temporary.open("wb") as output:
                    shutil.copyfileobj(response, output)
            except (URLError, TimeoutError, OSError) as error:
                temporary.unlink(missing_ok=True)
                print(f"  {error}", flush=True)
                continue
            temporary.replace(archive)
            break
        else:
            raise SystemExit(f"Could not download {filename}. Place the official archive at {archive} and rerun.")

    with ZipFile(archive) as dataset:
        for item in dataset.infolist():
            path = Path(item.filename)
            if len(path.parts) != 2 or item.is_dir():
                continue
            folder, name = path.parts
            if not ((folder in folders and name.endswith(".jpg")) or
                    (folder == "annotations" and name in annotation_names)):
                continue
            destination = root / folder / name
            destination.parent.mkdir(exist_ok=True)
            with dataset.open(item) as source, destination.with_suffix(".partial").open("wb") as output:
                shutil.copyfileobj(source, output)
            destination.with_suffix(".partial").replace(destination)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, default=Path("datasets/coco2017"))
    parser.add_argument("--train", action="store_true", help="Also install the 18 GB training image archive")
    args = parser.parse_args()
    root = args.root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    install(root, "annotations_trainval2017.zip", (), ("instances_val2017.json", "instances_train2017.json"))
    install(root, "val2017.zip", ("val2017",))
    if args.train:
        install(root, "train2017.zip", ("train2017",))
    print(f"COCO detector inputs installed at {root}")


if __name__ == "__main__":
    main()
