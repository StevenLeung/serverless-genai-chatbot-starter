import {type FC} from "react";
import {Box, Button, Modal, Typography} from "@mui/material";

interface ErrorModalProps {
    title?: string;
    message?: string;
    isOpen: boolean;
    onClose: () => void;
    buttonText?: string;
}

const modalStyle = {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
    width: 400,
    bgcolor: 'background.paper',
    border: '2px solid #000',
    boxShadow: 24,
    p: 4,
};

const ErrorModal: FC<ErrorModalProps> = ({
                                             title = 'Oops! An error occurred.',
                                             message,
                                             isOpen,
                                             onClose,
                                             buttonText = 'Reload'
                                         }) => {

    return (
        <Modal
            open={isOpen}
            aria-labelledby="modal-modal-title"
            aria-describedby="modal-modal-description"
        >
            <Box sx={modalStyle}>
                <Typography id="modal-modal-title" variant="h6" component="h2">
                    {title}
                </Typography>
                <Typography id="modal-modal-description" sx={{mt: 2}}>
                    {message}
                </Typography>
                <p>
                    <Button aria-label={'Reload Screen'} fullWidth variant={"contained"}
                            onClick={onClose}>{buttonText}</Button>
                </p>
            </Box>
        </Modal>);
}

export default ErrorModal;