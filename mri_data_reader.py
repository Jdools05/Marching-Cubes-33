import nibabel as nib
import os

# make the function visible to other modules
def load_mri_data(file_path):
    img = nib.load(file_path)
    data = img.get_fdata()
    return data

def file_options():
    """ provide list of available MRI data files """
    # We want a recursive listing in the nifti directory
    found_files = []
    for root, dirs, files in os.walk('mri-data\\dataset\\Nifti'):
        for file in files:
            found_files.append(file)
    # filter to only include .nii or .nii.gz files
    files = [f for f in found_files if f.endswith('.nii') or f.endswith('.nii.gz')]
    return files

def mri_data(filename):
    """ Find if the file exists and return its data. The filename is only the file name, not the full path. """
    # We want a recursive listing in the nifti directory
    for root, dirs, files in os.walk('mri-data\\dataset\\Nifti'):
        for file in files:
            if file == filename:
                data = load_mri_data(os.path.join(root, file))
                return data
    return None
