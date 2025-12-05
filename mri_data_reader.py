import nibabel as nib

# make the function visible to other modules
def load_mri_data(file_path):
    img = nib.load(file_path)
    data = img.get_fdata()
    return data
