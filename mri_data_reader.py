import nibabel as nib
import os

MRI_DATA_ROOT = os.environ.get(
    'MRI_DATA_ROOT',
    os.path.join('mri-data', 'dataset', 'Nifti'),
)


# make the function visible to other modules
def load_mri_data(file_path):
    img = nib.load(file_path)
    data = img.get_fdata()
    return data


def file_options():
    """ provide list of available MRI data files """
    found_files = []
    for root, dirs, files in os.walk(MRI_DATA_ROOT):
        for file in files:
            found_files.append(file)
    # filter to only include .nii or .nii.gz files
    files = [f for f in found_files if f.endswith('.nii') or f.endswith('.nii.gz')]
    return sorted(files)


def mri_data(filename):
    """ Find if the file exists and return its data. The filename is only the file name, not the full path. """
    for root, dirs, files in os.walk(MRI_DATA_ROOT):
        for file in files:
            if file == filename:
                data = load_mri_data(os.path.join(root, file))
                return data
    return None
