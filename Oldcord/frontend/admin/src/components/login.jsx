import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import DefaultAvatar from '../assets/default-avatar.png';
import OldcordLogo from '../assets/img_oldcord_logo.svg';
import LoginSplash from '../assets/login_splash.png';
import { useAuthUser } from './context/AuthContext';

const Login = () => {
  const navigate = useNavigate();
  const { isLoading, user } = useAuthUser();

  useEffect(() => {
    if (!isLoading && user?.staff_details) {
      navigate('/', { replace: true });
    }
  }, [isLoading, navigate, user]);

  const handleSubmit = (event) => {
    event.preventDefault();

    navigate('/');
  };

  return (
    <div style={{ display: 'flex', flex: 1, minHeight: '100vh' }}>
      <div className='loginPage-container' style={{ backgroundImage: `url('${LoginSplash}')` }}>
        <div className='admin-logo'>
          <img src={OldcordLogo} alt='ReviveCord Logo' style={{ fill: '#1f6ad3' }} />
        </div>
        <form onSubmit={handleSubmit}>
          <div className='loginPage-card'>
            <div className='loginPage-card-contents'>
              <div
                className='loginPage-account avatar'
                style={{ backgroundImage: `url('${DefaultAvatar}')` }}
              ></div>
              <div className='loginPage-card-text'>
                Sign in with the first account or an account given panel access by the instance
                owner.
              </div>
            </div>
            <button
              className='loginPage-submit-button'
              onClick={() => {
                location.href = `/login?redirect_to=%2Fadmin`;
              }}
            >
              SIGN IN WITH REVIVECORD
            </button>{' '}
            {/* Add type="submit" */}
          </div>
        </form>
      </div>
    </div>
  );
};

export default Login;
